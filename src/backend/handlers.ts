import Resolver from '@forge/resolver';
import { AppError, type Deps } from './deps';
import { analysisKey, assertIssueKey, getAnalysis } from './analysis-service';
import { createCapaTasks, draftEightD, supplierHistoryFor } from './capa-service';
import { getConfig } from './config';
import { getCorpus, upsertCorpus } from './corpus';
import { loadSampleData } from './loader';
import { getIssue, issueToNc } from './jira';
import { appDeps, userDeps } from './forge-deps';
import { analyze, ANALYSIS_VERSION } from '../core';

type Ctx = { extension?: { issue?: { key?: string } }; siteUrl?: string };

/** Errors the user should see go back as { error }; anything else is logged and hidden. */
async function safe<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error('[capa-copilot] unexpected error', e);
    return { error: 'Something went wrong in CAPA Copilot. Try again, or check the app logs.' };
  }
}

function issueFromContext(ctx: Ctx): string {
  const key = ctx.extension?.issue?.key;
  if (!key) throw new AppError('Open this panel from a Jira issue.');
  return key;
}

const panel = new Resolver();
panel.define('getAnalysis', ({ context, payload }) =>
  safe(() => getAnalysis(userDeps(), issueFromContext(context as Ctx), { refresh: !!(payload as { refresh?: boolean })?.refresh })),
);
panel.define('draft8D', ({ context }) => safe(() => draftEightD(userDeps(), issueFromContext(context as Ctx), (context as Ctx).siteUrl)));
panel.define('createCapaTasks', ({ context }) => safe(() => createCapaTasks(userDeps(), issueFromContext(context as Ctx))));
export const panelResolver = panel.getDefinitions();

const admin = new Resolver();
admin.define('getStatus', () => safe(() => getConfig(userDeps().store)));
admin.define('loadSampleData', ({ context, payload }) =>
  safe(() => {
    const siteUrl = (context as Ctx).siteUrl;
    const projectKey = (payload as { projectKey?: string })?.projectKey;
    return loadSampleData(userDeps(), { ...(projectKey ? { projectKey } : {}), ...(siteUrl ? { siteUrl } : {}) });
  }),
);
export const adminResolver = admin.getDefinitions();

interface IssueEvent {
  issue?: { key?: string; fields?: { project?: { key?: string } } };
}

/** avi:jira:created:issue — analyse new nonconformances so the panel opens instantly. */
export async function onIssueCreated(event: IssueEvent): Promise<void> {
  const deps: Deps = appDeps();
  const key = event.issue?.key;
  if (!key) return;
  const { projectKey } = await getConfig(deps.store);
  if (event.issue?.fields?.project?.key && event.issue.fields.project.key !== projectKey) return;
  const issue = await getIssue(deps.app, key);
  if (issue.fields.project?.key !== projectKey) return;
  const labels = issue.fields.labels ?? [];
  // CAPA sub-tasks and bulk-loaded demo history are not new nonconformances.
  if (labels.includes('capa-action') || labels.includes('capa-demo')) return;
  const nc = issueToNc(issue);
  await upsertCorpus(deps, nc);
  const corpus = await getCorpus(deps);
  const analysis = analyze(nc, corpus.items, deps.now());
  await deps.store.set(analysisKey(key), { analysis, issueUpdated: issue.fields.updated, corpusFetchedAt: corpus.fetchedAt, version: ANALYSIS_VERSION });
  const top = analysis.matches[0];
  deps.log?.('trigger: analysis cached', { issueKey: key, matches: analysis.matches.length, top: top ? `${top.key} ${top.matchPercent}%` : 'none', containment: analysis.containment.headline });
}

/* Rovo actions. Inputs come from the model, so they are validated; identity comes from Forge. */

interface ActionPayload {
  issueKey?: string;
  supplier?: string;
  supplierLot?: string;
  limit?: number;
  context?: { jira?: { issueKey?: string } };
}

function actionIssueKey(p: ActionPayload): string {
  return assertIssueKey(p.issueKey || p.context?.jira?.issueKey);
}

export async function findSimilarAction(payload: ActionPayload) {
  return safe(async () => {
    const view = await getAnalysis(userDeps(), actionIssueKey(payload));
    if (!view.applicable || !view.analysis) return { issueKey: view.issueKey, message: `${view.issueKey} is not in the quality project ${view.projectKey}.` };
    const limit = Math.min(Math.max(Number(payload.limit) || 3, 1), 3);
    const a = view.analysis;
    return {
      issueKey: view.issueKey,
      summary: view.nc?.summary,
      similarCases: a.matches.slice(0, limit).map((m) => ({ key: m.key, summary: m.summary, matchPercent: m.matchPercent, why: m.reasons, rootCause: m.rootCause, correctiveAction: m.correctiveAction, closed: m.resolved })),
      containment: a.containment,
      likelyRootCauses: a.likelyRootCauses,
      searched: a.corpusSize,
    };
  });
}

export async function draftEightDAction(payload: ActionPayload) {
  return safe(() => draftEightD(userDeps(), actionIssueKey(payload)));
}

export async function createCapaAction(payload: ActionPayload) {
  return safe(() => createCapaTasks(userDeps(), actionIssueKey(payload)));
}

export async function supplierHistoryAction(payload: ActionPayload) {
  return safe(() => {
    const q: { issueKey?: string; supplier?: string; supplierLot?: string } = {};
    if (payload.supplierLot) q.supplierLot = String(payload.supplierLot).slice(0, 60);
    if (payload.supplier) q.supplier = String(payload.supplier).slice(0, 120);
    const key = payload.issueKey || payload.context?.jira?.issueKey;
    if (key) q.issueKey = assertIssueKey(key);
    if (!q.issueKey && !q.supplier && !q.supplierLot) throw new AppError('Give a supplier lot, a supplier name or an issue key.');
    return supplierHistoryFor(userDeps(), q);
  });
}
