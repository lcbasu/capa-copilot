import { route } from '@forge/api';
import { DEMO_LABEL, NC_LABEL, SAMPLE_CASES, sampleDescription, sampleLabel, textToAdf } from '../core';
import { AppError, expectJson, JSON_HEADERS, type Api, type Deps } from './deps';
import { DEFAULT_PROJECT_KEY, getConfig, saveConfig, validProjectKey } from './config';
import { invalidateCorpus } from './corpus';
import { jqlString, searchIssues } from './jira';

export interface LoadResult {
  projectKey: string;
  projectCreated: boolean;
  issuesCreated: number;
  issuesExisting: number;
  issuesResolved: number;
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

async function resolveIssue(api: Api, key: string): Promise<boolean> {
  const tr = await expectJson<{ transitions?: { id: string; to?: { statusCategory?: { key: string } } }[] }>(
    await api.requestJira(route`/rest/api/3/issue/${key}/transitions`, { headers: { Accept: 'application/json' } }),
    `Reading transitions for ${key}`,
  );
  const done = tr.transitions?.find((t) => t.to?.statusCategory?.key === 'done');
  if (!done) return false;
  const res = await api.requestJira(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id: done.id } }) });
  return res.ok;
}

/**
 * Load the sample plant idempotently: creates only the sample issues not already present
 * (matched by their capa-demo-<id> label), then closes the historical ones.
 */
export async function loadSampleData(deps: Deps, input: { projectKey?: string; siteUrl?: string }): Promise<LoadResult> {
  const api = deps.user;
  if (!api) throw new AppError('Loading sample data must run as a signed-in admin.', 401);
  const projectKey = (input.projectKey ?? DEFAULT_PROJECT_KEY).trim().toUpperCase();
  if (!validProjectKey(projectKey)) throw new AppError('Project key must be 2–10 capital letters or digits, starting with a letter.');

  const { created: projectCreated } = await ensureProject(api, projectKey);
  const existing = await searchIssues(api, `project = ${jqlString(projectKey)} AND labels = ${jqlString(DEMO_LABEL)}`, ['labels', 'summary', 'status', 'resolution'], 200);
  const byLabel = new Map<string, (typeof existing)[number]>();
  for (const i of existing) for (const l of i.fields.labels ?? []) byLabel.set(l, i);

  const missing = SAMPLE_CASES.filter((c) => !byLabel.has(sampleLabel(c)));
  const createdKeys = new Map<string, string>();
  let createdCount = 0;
  if (missing.length) {
    const typeId = await taskTypeId(api, projectKey);
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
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
      const bulk = await expectJson<{ issues?: { key: string }[]; errors?: unknown[] }>(res, 'Creating sample issues');
      createdCount += bulk.issues?.length ?? 0;
      if (bulk.errors?.length) deps.log?.('bulk create errors', { errors: JSON.stringify(bulk.errors).slice(0, 500) });
      // Bulk create returns issues in request order, skipping failed ones; map by position only when none failed.
      if (!bulk.errors?.length) (bulk.issues ?? []).forEach((iss, j) => createdKeys.set(batch[j]!.id, iss.key));
    }
  }

  // Close every resolved sample case that is not closed yet (covers re-runs after a partial load).
  const after = createdKeys.size === missing.length ? undefined : await searchIssues(api, `project = ${jqlString(projectKey)} AND labels = ${jqlString(DEMO_LABEL)}`, ['labels', 'status', 'resolution', 'summary'], 200);
  const keyFor = (id: string): { key: string; done: boolean } | undefined => {
    const c = SAMPLE_CASES.find((s) => s.id === id)!;
    const iss = (after ?? existing).find((i) => i.fields.labels?.includes(sampleLabel(c)));
    if (iss) return { key: iss.key, done: !!iss.fields.resolution || iss.fields.status?.statusCategory?.key === 'done' };
    const k = createdKeys.get(id);
    return k ? { key: k, done: false } : undefined;
  };
  const toResolve = SAMPLE_CASES.filter((c) => c.resolved)
    .map((c) => keyFor(c.id))
    .filter((x): x is { key: string; done: boolean } => !!x && !x.done)
    .map((x) => x.key);
  let resolvedCount = 0;
  await pool(toResolve, 5, async (key) => {
    if (await resolveIssue(api, key)) resolvedCount++;
  });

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

  const openIssues = SAMPLE_CASES.filter((c) => !c.resolved)
    .map((c) => ({ c, k: keyFor(c.id) }))
    .filter((x) => x.k)
    .map((x) => ({ key: x.k!.key, summary: x.c.summary }));
  const result: LoadResult = {
    projectKey,
    projectCreated,
    issuesCreated: createdCount,
    issuesExisting: existing.length,
    issuesResolved: resolvedCount,
    spaceCreated: !!space?.created,
    openIssues,
  };
  if (space) result.spaceKey = space.spaceKey;
  if (spaceError) result.spaceError = spaceError;
  deps.log?.('sample data loaded', { ...result, openIssues: openIssues.length });
  return result;
}
