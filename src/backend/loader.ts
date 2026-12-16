import { route } from '@forge/api';
import { DEMO_LABEL, NC_LABEL, SAMPLE_CASES, sampleDescription, sampleLabel, textToAdf } from '../core';
import { AppError, expectJson, JSON_HEADERS, type Api, type Deps } from './deps';
import { DEFAULT_PROJECT_KEY, getConfig, saveConfig, validProjectKey } from './config';
import { invalidateCorpus } from './corpus';
import { jqlString, searchIssues } from './jira';

export interface LoadResult {
  projectKey: string;
  /** Sample issues present in the project. */
  issues: number;
  /** Historical sample issues closed. */
  closed: number;
  spaceKey?: string;
  spaceCreated: boolean;
  spaceError?: string;
  openIssues: { key: string; summary: string }[];
}

const PROJECT_NAME = 'Quality (CAPA Copilot demo)';
const SPACE_NAME = 'Quality (CAPA Copilot demo)';
const TEMPLATE = 'com.atlassian.jira-core-project-templates:jira-core-project-management';

async function ensureProject(api: Api, projectKey: string): Promise<{ created: boolean }> {
  const res = await api.requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (res.ok) return { created: false };
  if (res.status !== 404) await expectJson(res, `Reading project ${projectKey}`);
  const me = await expectJson<{ accountId: string }>(await api.requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } }), 'Reading your account');
  const create = await api.requestJira(route`/rest/api/3/project`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      key: projectKey,
      name: PROJECT_NAME,
      description: 'Demo quality project with sample nonconformances loaded by CAPA Copilot. Fictional data.',
      projectTypeKey: 'business',
      projectTemplateKey: TEMPLATE,
      leadAccountId: me.accountId,
      assigneeType: 'PROJECT_LEAD',
    }),
  });
  await expectJson(create, `Creating project ${projectKey} (needs the Jira admin permission)`);
  return { created: true };
}

async function taskTypeId(api: Api, projectKey: string): Promise<string> {
  const res = await api.requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, { headers: { Accept: 'application/json' } });
  const meta = await expectJson<{ issueTypes?: { id: string; name: string; subtask: boolean }[] }>(res, 'Reading issue types');
  const types = (meta.issueTypes ?? []).filter((t) => !t.subtask);
  const t = types.find((x) => /^task$/i.test(x.name)) ?? types.find((x) => /bug|task/i.test(x.name)) ?? types[0];
  if (!t) throw new AppError(`Project ${projectKey} has no issue type to create nonconformances.`);
  return t.id;
}

async function ensureSpace(api: Api): Promise<{ spaceId: string; spaceKey: string; created: boolean }> {
  const key = 'QUAL';
  const found = await expectJson<{ results?: { id: string; key: string }[] }>(
    await api.requestConfluence(route`/wiki/api/v2/spaces?keys=${key}&limit=1`, { headers: { Accept: 'application/json' } }),
    'Finding the Confluence space',
  );
  const hit = found.results?.[0];
  if (hit) return { spaceId: hit.id, spaceKey: hit.key, created: false };
  const created = await expectJson<{ id: string; key: string }>(
    await api.requestConfluence(route`/wiki/api/v2/spaces`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ key, name: SPACE_NAME, description: { value: 'Draft 8D reports from CAPA Copilot (demo).', representation: 'plain' } }) }),
    'Creating the Confluence space',
  );
  return { spaceId: created.id, spaceKey: created.key, created: true };
}

/** Run promises with limited concurrency (Jira rate limits). */
export async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!);
  });
  await Promise.all(workers);
}

interface Transitions {
  transitions?: { id: string; to?: { statusCategory?: { key: string } } }[];
}

async function doneTransition(api: Api, key: string): Promise<string | undefined> {
  const tr = await expectJson<Transitions>(await api.requestJira(route`/rest/api/3/issue/${key}/transitions`, { headers: { Accept: 'application/json' } }), `Reading transitions for ${key}`);
  return tr.transitions?.find((t) => t.to?.statusCategory?.key === 'done')?.id;
}

async function transition(api: Api, key: string, id: string): Promise<boolean> {
  const res = await api.requestJira(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id } }) });
  return res.ok;
}

/** Most issues a single closeSampleIssues call handles, to stay well inside the 25 s resolver limit. */
export const CLOSE_CHUNK = 12;

/**
 * Close (transition to Done) a chunk of sample issues. The admin page calls this repeatedly
 * with the `toClose` list from loadSampleData and shows progress. One transitions lookup
 * per chunk: sample issues share a workflow; per-issue lookup only as a fallback.
 */
export async function closeSampleIssues(deps: Deps, keys: string[]): Promise<{ closed: number; failed: string[] }> {
  const api = deps.user;
  if (!api) throw new AppError('Closing sample issues must run as a signed-in admin.', 401);
  const chunk = keys.slice(0, CLOSE_CHUNK).map((k) => String(k).toUpperCase()).filter((k) => /^[A-Z][A-Z0-9]{1,9}-\d+$/.test(k));
  if (!chunk.length) return { closed: 0, failed: [] };
  const shared = await doneTransition(api, chunk[0]!);
  let closed = 0;
  const failed: string[] = [];
  await pool(chunk, 6, async (key) => {
    let ok = shared ? await transition(api, key, shared) : false;
    if (!ok) {
      const own = await doneTransition(api, key);
      ok = own ? await transition(api, key, own) : false;
    }
    if (ok) closed++;
    else failed.push(key);
  });
  return { closed, failed };
}

/** Most sample issues created per step (bulk create of 45 took ~16 s on a real site). */
export const CREATE_CHUNK = 15;

/** Client-carried progress, so a step never depends on the search index having caught up. */
export interface LoadState {
  /** Sample id → issue key, for issues this run created or found. */
  known?: Record<string, string>;
  /** Keys already closed (or attempted) this run. */
  closed?: string[];
}

export interface LoadStep {
  projectKey: string;
  phase: 'project' | 'create' | 'close' | 'done';
  finished: boolean;
  message: string;
  state: LoadState;
  progress: { present: number; closed: number; total: number; toClose: number };
  result?: LoadResult;
}

/**
 * Load the sample plant one bounded step at a time (each call stays well inside the 25 s
 * resolver limit). Idempotent and resumable: issues are matched by their capa-demo-<id>
 * label, so running it again only adds what is missing. The admin page calls it until
 * `finished`, passing back `state`.
 */
export async function sampleDataStep(deps: Deps, input: { projectKey?: string; siteUrl?: string; state?: LoadState }): Promise<LoadStep> {
  const api = deps.user;
  if (!api) throw new AppError('Loading sample data must run as a signed-in admin.', 401);
  const projectKey = (input.projectKey ?? DEFAULT_PROJECT_KEY).trim().toUpperCase();
  if (!validProjectKey(projectKey)) throw new AppError('Project key must be 2–10 capital letters or digits, starting with a letter.');
  const known: Record<string, string> = { ...(input.state?.known ?? {}) };
  const closed = new Set(input.state?.closed ?? []);
  const total = SAMPLE_CASES.length;
  const toCloseTotal = SAMPLE_CASES.filter((c) => c.resolved).length;
  const step = (phase: LoadStep['phase'], message: string, extra: Partial<LoadStep> = {}): LoadStep => ({
    projectKey,
    phase,
    finished: phase === 'done',
    message,
    state: { known, closed: [...closed] },
    progress: { present: Object.keys(known).length, closed: closed.size, total, toClose: toCloseTotal },
    ...extra,
  });

  const { created: projectCreated } = await ensureProject(api, projectKey);
  if (projectCreated) return step('project', `Project ${projectKey} created.`);

  const existing = await searchIssues(api, `project = ${jqlString(projectKey)} AND labels = ${jqlString(DEMO_LABEL)}`, ['labels', 'status', 'resolution'], 200);
  for (const c of SAMPLE_CASES) {
    const hit = existing.find((i) => i.fields.labels?.includes(sampleLabel(c)));
    if (!hit) continue;
    known[c.id] = hit.key;
    if (hit.fields.resolution || hit.fields.status?.statusCategory?.key === 'done') closed.add(hit.key);
  }

  const missing = SAMPLE_CASES.filter((c) => !known[c.id]);
  if (missing.length) {
    const batch = missing.slice(0, CREATE_CHUNK);
    const typeId = await taskTypeId(api, projectKey);
    const res = await api.requestJira(route`/rest/api/3/issue/bulk`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        issueUpdates: batch.map((c) => ({
          fields: {
            project: { key: projectKey },
            issuetype: { id: typeId },
            summary: c.summary,
            description: textToAdf(sampleDescription(c)),
            labels: [DEMO_LABEL, NC_LABEL, sampleLabel(c)],
          },
        })),
      }),
    });
    const bulk = await expectJson<{ issues?: { key: string }[]; errors?: { failedElementNumber?: number }[] }>(res, 'Creating sample issues');
    // Bulk create returns created issues in request order, skipping failed elements.
    const failedIdx = new Set((bulk.errors ?? []).map((e) => e.failedElementNumber));
    const ok = batch.filter((_, j) => !failedIdx.has(j));
    (bulk.issues ?? []).forEach((iss, j) => {
      if (ok[j]) known[ok[j]!.id] = iss.key;
    });
    if (!bulk.issues?.length) throw new AppError(`Creating sample issues failed: ${JSON.stringify(bulk.errors ?? []).slice(0, 300)}`);
    return step('create', `Created ${bulk.issues.length} sample issues.`);
  }

  const toClose = SAMPLE_CASES.filter((c) => c.resolved && known[c.id] && !closed.has(known[c.id]!)).map((c) => known[c.id]!);
  if (toClose.length) {
    const chunk = toClose.slice(0, CLOSE_CHUNK);
    const r = await closeSampleIssues(deps, chunk);
    for (const k of chunk) closed.add(k); // failed ones too, so a workflow without Done cannot loop forever
    return step('close', `Closed ${r.closed} historical cases${r.failed.length ? `; could not close ${r.failed.join(', ')}` : ''}.`);
  }

  let space: { spaceId: string; spaceKey: string; created: boolean } | undefined;
  let spaceError: string | undefined;
  try {
    space = await ensureSpace(api);
  } catch (e) {
    spaceError = e instanceof Error ? e.message : String(e);
  }
  const prior = await getConfig(deps.store);
  await saveConfig(deps.store, {
    ...prior,
    projectKey,
    ...(space ? { spaceId: space.spaceId, spaceKey: space.spaceKey } : {}),
    ...(input.siteUrl ? { siteUrl: input.siteUrl } : {}),
  });
  await invalidateCorpus(deps, projectKey);
  const result: LoadResult = {
    projectKey,
    issues: Object.keys(known).length,
    closed: SAMPLE_CASES.filter((c) => c.resolved && known[c.id] && closed.has(known[c.id]!)).length,
    spaceCreated: !!space?.created,
    openIssues: SAMPLE_CASES.filter((c) => !c.resolved && known[c.id]).map((c) => ({ key: known[c.id]!, summary: c.summary })),
  };
  if (space) result.spaceKey = space.spaceKey;
  if (spaceError) result.spaceError = spaceError;
  deps.log?.('sample data ready', { projectKey, issues: result.issues, closed: result.closed, space: result.spaceKey ?? spaceError });
  return step('done', `Sample plant ready in ${projectKey}.`, { result });
}

/** Run every step (scripts and tests). The admin page drives the same steps one call at a time. */
export async function loadAllSampleData(deps: Deps, input: { projectKey?: string; siteUrl?: string }, onStep?: (s: LoadStep) => void): Promise<LoadStep> {
  let state: LoadState = {};
  for (let i = 0; i < 40; i++) {
    const s = await sampleDataStep(deps, { ...input, state });
    onStep?.(s);
    if (s.finished) return s;
    state = s.state;
  }
  throw new AppError('Sample data did not finish loading; run it again.');
}
