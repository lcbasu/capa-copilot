import { route } from '@forge/api';
import { buildEightD, capaActions, renderEightDStorage, supplierHistory, textToAdf, type SupplierHistory } from '../core';
import { AppError, expectJson, JSON_HEADERS, type Api, type Deps } from './deps';
import { getConfig, saveConfig, type AppConfig } from './config';
import { requireAnalysis, assertIssueKey } from './analysis-service';
import { getCorpus } from './corpus';
import { getIssue, issueToNc, visibleKeys } from './jira';

export const CAPA_LABEL = 'capa-action';

export interface EightDResult {
  issueKey: string;
  pageId: string;
  url: string;
  title: string;
  created: boolean;
}

interface PageResponse {
  id: string;
  title: string;
  _links?: { webui?: string; base?: string };
}

function needUser(deps: Deps): Api {
  if (!deps.user) throw new AppError('This action must run as a signed-in user.', 401);
  return deps.user;
}

function pageUrl(page: PageResponse, siteUrl: string | undefined): string {
  const webui = page._links?.webui ?? `/pages/${page.id}`;
  const base = page._links?.base ?? (siteUrl ? `${siteUrl}/wiki` : '');
  return `${base}${webui}`;
}

/** Stable remote-link id per issue: re-posting replaces the link instead of adding one. */
export const remoteLinkId = (issueKey: string): string => `capa-copilot-8d:${issueKey}`;

/** Find the configured 8D space, or the space with key QUAL (read only), and remember it. */
async function resolveSpace(deps: Deps, user: Api, config: AppConfig): Promise<AppConfig> {
  if (config.spaceId && config.siteUrl) return config;
  const res = await user.requestConfluence(route`/wiki/api/v2/spaces?keys=${config.spaceKey ?? 'QUAL'}&limit=1`, { headers: { Accept: 'application/json' } });
  const list = await expectJson<{ results?: { id: string; key: string }[]; _links?: { base?: string } }>(res, 'Finding the Confluence space');
  const space = list.results?.[0];
  const next: AppConfig = { ...config };
  if (!next.spaceId && space) {
    next.spaceId = space.id;
    next.spaceKey = space.key;
  }
  if (!next.siteUrl && list._links?.base) next.siteUrl = list._links.base.replace(/\/wiki\/?$/, '');
  if (next.spaceId !== config.spaceId || next.siteUrl !== config.siteUrl) await saveConfig(deps.store, next);
  return next;
}

/** Only a page whose status is "current" counts; trashed, archived or deleted pages do not. */
async function livePage(user: Api, pageId: string): Promise<boolean> {
  const res = await user.requestConfluence(route`/wiki/api/v2/pages/${pageId}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  const page = (await res.json()) as { status?: string };
  return page.status === 'current';
}

/** Create (once) the 8D draft page in Confluence and link it both ways with the Jira issue. */
export async function draftEightD(deps: Deps, issueKey: string, siteUrl?: string): Promise<EightDResult> {
  const user = needUser(deps);
  const key = assertIssueKey(issueKey);
  const config = await resolveSpace(deps, user, await getConfig(deps.store));
  const site = siteUrl ?? config.siteUrl;
  if (!config.spaceId) throw new AppError('No Confluence space is set up yet. A Jira admin can set one on the CAPA Copilot admin page (Load sample plant data).');

  const existing = await deps.store.get<EightDResult>(`8d:${key}`);
  if (existing && (await livePage(user, existing.pageId))) return { ...existing, created: false };

  const view = await requireAnalysis(deps, key);
  const issueUrl = site ? `${site}/browse/${key}` : undefined;
  const opts = { ...(site ? { siteUrl: site } : {}), ...(issueUrl ? { issueUrl } : {}) };
  const report = buildEightD(view.nc, view.analysis, opts);
  const body = renderEightDStorage(report, opts);

  const create = (title: string) =>
    user.requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ spaceId: config.spaceId, status: 'current', title, body: { representation: 'storage', value: body } }),
    });
  let res = await create(report.title);
  let page: PageResponse;
  if (res.status === 400 || res.status === 409) {
    // Title taken: reuse a live page with that title, else (e.g. the old one is in the trash) use a dated title.
    const found = await user.requestConfluence(route`/wiki/api/v2/spaces/${config.spaceId}/pages?title=${report.title}&status=current&limit=1`, { headers: { Accept: 'application/json' } });
    const list = await expectJson<{ results?: PageResponse[] }>(found, 'Finding the existing 8D page');
    if (list.results?.[0]) page = list.results[0];
    else {
      res = await create(`${report.title} (${deps.now().toISOString().slice(0, 16).replace('T', ' ')} UTC)`.slice(0, 255));
      page = await expectJson<PageResponse>(res, 'Creating the 8D page');
    }
  } else {
    page = await expectJson<PageResponse>(res, 'Creating the 8D page');
  }
  const url = pageUrl(page, site);

  // Jira → Confluence: a remote link on the issue (stable id, so a redraft replaces it).
  // Confluence → Jira: the link in the page header.
  if (existing) {
    // Links written before the stable id existed were keyed by page id.
    await user.requestJira(route`/rest/api/3/issue/${key}/remotelink?globalId=${`capa-copilot-8d-${existing.pageId}`}`, { method: 'DELETE' });
  }
  const link = await user.requestJira(route`/rest/api/3/issue/${key}/remotelink`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ globalId: remoteLinkId(key), relationship: '8D report', object: { url, title: page.title ?? report.title, summary: 'Draft 8D report (CAPA Copilot)' } }),
  });
  await expectJson(link, 'Linking the 8D page to the issue');

  const result: EightDResult = { issueKey: key, pageId: page.id, url, title: page.title ?? report.title, created: true };
  await deps.store.set(`8d:${key}`, result);
  deps.log?.('8D page created', { issueKey: key, pageId: page.id, replaced: existing?.pageId ?? null });
  return result;
}

export interface CapaTasksResult {
  issueKey: string;
  created: boolean;
  tasks: { key: string; summary: string }[];
}

interface IssueTypeMeta {
  id: string;
  name: string;
  subtask: boolean;
}

function addDays(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86400_000).toISOString().slice(0, 10);
}

/** Create (once) the CAPA actions as sub-tasks of the nonconformance. */
export async function createCapaTasks(deps: Deps, issueKey: string): Promise<CapaTasksResult> {
  const user = needUser(deps);
  const key = assertIssueKey(issueKey);
  const existing = await deps.store.get<CapaTasksResult>(`capa:${key}`);
  if (existing) return { ...existing, created: false };

  const view = await requireAnalysis(deps, key);
  const actions = capaActions(view.nc, view.analysis);
  const metaRes = await user.requestJira(route`/rest/api/3/issue/createmeta/${view.projectKey}/issuetypes`, { headers: { Accept: 'application/json' } });
  const meta = await expectJson<{ issueTypes?: IssueTypeMeta[]; values?: IssueTypeMeta[] }>(metaRes, 'Reading issue types');
  const types = meta.issueTypes ?? meta.values ?? [];
  const sub = types.find((t) => t.subtask);
  const task = types.find((t) => !t.subtask && /task/i.test(t.name)) ?? types.find((t) => !t.subtask);
  if (!sub && !task) throw new AppError(`No issue type available to create CAPA tasks in ${view.projectKey}.`);

  const now = deps.now();
  const build = (withDue: boolean) => ({
    issueUpdates: actions.map((a) => ({
      fields: {
        project: { key: view.projectKey },
        issuetype: { id: (sub ?? task)!.id },
        ...(sub ? { parent: { key } } : {}),
        summary: `[${a.discipline}] ${a.summary}`.slice(0, 254),
        description: textToAdf(`${a.type} action for ${key} (8D ${a.discipline}).\n${a.detail}\nDue: ${addDays(now, a.dueInDays)}\nCreated by CAPA Copilot.`),
        labels: [CAPA_LABEL],
        ...(withDue ? { duedate: addDays(now, a.dueInDays) } : {}),
      },
    })),
  });
  type Bulk = { issues?: { key: string }[]; errors?: unknown[] };
  let res = await user.requestJira(route`/rest/api/3/issue/bulk`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(build(true)) });
  let bulk = res.ok ? ((await res.json()) as Bulk) : undefined;
  if (!bulk || !bulk.issues?.length) {
    // Due date is not on every create screen; retry without it.
    res = await user.requestJira(route`/rest/api/3/issue/bulk`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(build(false)) });
    bulk = await expectJson<Bulk>(res, 'Creating CAPA tasks');
  }
  const created = bulk.issues ?? [];
  if (!created.length) throw new AppError(`Creating CAPA tasks failed: ${JSON.stringify(bulk.errors ?? []).slice(0, 300)}`);

  if (!sub) {
    // No sub-task type: link the tasks to the nonconformance instead.
    for (const t of created) {
      await user.requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: t.key }, outwardIssue: { key } }),
      });
    }
  }
  const result: CapaTasksResult = { issueKey: key, created: true, tasks: created.map((t, i) => ({ key: t.key, summary: `[${actions[i]!.discipline}] ${actions[i]!.summary}` })) };
  await deps.store.set(`capa:${key}`, result);
  deps.log?.('CAPA tasks created', { issueKey: key, count: created.length });
  return result;
}

/** Supplier / lot history from an issue key or explicit supplier/lot. */
export async function supplierHistoryFor(deps: Deps, q: { issueKey?: string; supplier?: string; supplierLot?: string }): Promise<SupplierHistory> {
  let { supplier, supplierLot } = q;
  let excludeKey: string | undefined;
  if (q.issueKey && !supplier && !supplierLot) {
    const nc = issueToNc(await getIssue(deps.user ?? deps.app, assertIssueKey(q.issueKey)));
    supplier = nc.supplier;
    supplierLot = nc.supplierLot;
    excludeKey = nc.key;
  }
  const corpus = await getCorpus(deps);
  const history = supplierHistory(corpus.items, {
    ...(supplier ? { supplier } : {}),
    ...(supplierLot ? { supplierLot } : {}),
    ...(excludeKey ? { excludeKey } : {}),
  });
  if (!deps.user || !history.issues.length) return history;
  const visible = await visibleKeys(deps.user, history.issues.map((i) => i.key));
  const issues = history.issues.filter((i) => visible.has(i.key));
  const open = issues.filter((i) => !i.resolved).length;
  return { ...history, issues, total: issues.length, open, closed: issues.length - open };
}
