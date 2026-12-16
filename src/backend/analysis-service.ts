import { analyze, ANALYSIS_VERSION, type Analysis, type Nonconformance } from '../core';
import { AppError, type Deps } from './deps';
import { getConfig } from './config';
import { getCorpus } from './corpus';
import { getIssue, issueToNc, visibleKeys } from './jira';

export interface AnalysisView {
  issueKey: string;
  projectKey: string;
  /** False when the issue is outside the configured quality project. */
  applicable: boolean;
  nc?: Nonconformance;
  analysis?: Analysis;
  /** True when served from the KVS cache without recomputing. */
  cached?: boolean;
  /** True when served from cache without checking Jira for edits; the panel revalidates in the background. */
  unverified?: boolean;
}

export interface CachedAnalysis {
  analysis: Analysis;
  issueUpdated?: string;
  corpusFetchedAt: string;
  projectKey?: string;
}

/** A cached analysis older than this is still shown first, then revalidated. */
export const FAST_PATH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const analysisKey = (issueKey: string): string => `analysis:v${ANALYSIS_VERSION}:${issueKey}`;

const ISSUE_KEY = /^[A-Z][A-Z0-9]{1,9}-\d{1,9}$/;

export function assertIssueKey(key: unknown): string {
  const k = typeof key === 'string' ? key.trim().toUpperCase() : '';
  if (!ISSUE_KEY.test(k)) throw new AppError('Give a Jira issue key such as QUAL-12.');
  return k;
}

/**
 * The single entry point for an analysis. The panel, trigger and Rovo actions all call
 * this, so they show the same matches. Reads the target as the user when there is one.
 */
export async function getAnalysis(deps: Deps, issueKey: string, opts: { refresh?: boolean; fast?: boolean } = {}): Promise<AnalysisView> {
  const key = assertIssueKey(issueKey);

  if (opts.fast && !opts.refresh) {
    // Fast path for the panel's first paint: two KVS reads and one visibility search.
    // The issue key comes from the Forge context, so Jira has already authorised the viewer.
    const [config, cached] = await Promise.all([getConfig(deps.store), deps.store.get<CachedAnalysis>(analysisKey(key))]);
    const fresh = cached && cached.projectKey === config.projectKey && deps.now().getTime() - Date.parse(cached.analysis.computedAt) < FAST_PATH_MAX_AGE_MS;
    if (fresh) {
      const tKvs = Date.now();
      const analysis = await forViewer(deps, cached.analysis);
      deps.log?.('timing fast path', { issueKey: key, visibilityMs: Date.now() - tKvs });
      return { issueKey: key, projectKey: config.projectKey, applicable: true, analysis, cached: true, unverified: true };
    }
  }

  const [config, issue, cached] = await Promise.all([getConfig(deps.store), getIssue(deps.user ?? deps.app, key), deps.store.get<CachedAnalysis>(analysisKey(key))]);
  const { projectKey } = config;
  if (issue.fields.project?.key !== projectKey) return { issueKey: key, projectKey, applicable: false };

  const nc = issueToNc(issue);
  const corpus = await getCorpus(deps, opts.refresh ? { refresh: true } : {});
  let analysis: Analysis;
  let fromCache = false;
  if (!opts.refresh && cached && cached.issueUpdated === issue.fields.updated && cached.corpusFetchedAt === corpus.fetchedAt) {
    analysis = cached.analysis;
    fromCache = true;
  } else {
    analysis = analyze(nc, corpus.items, deps.now());
    await deps.store.set(analysisKey(key), cacheEntry(analysis, corpus.fetchedAt, projectKey, issue.fields.updated));
  }
  return { issueKey: key, projectKey, applicable: true, nc, analysis: await forViewer(deps, analysis), cached: fromCache };
}

export function cacheEntry(analysis: Analysis, corpusFetchedAt: string, projectKey: string, issueUpdated?: string): CachedAnalysis {
  const entry: CachedAnalysis = { analysis, corpusFetchedAt, projectKey };
  if (issueUpdated) entry.issueUpdated = issueUpdated;
  return entry;
}

/** The corpus is read as the app; only show a user the past cases they can open. */
async function forViewer(deps: Deps, analysis: Analysis): Promise<Analysis> {
  if (!deps.user || !analysis.matches.length) return analysis;
  const visible = await visibleKeys(deps.user, analysis.matches.map((m) => m.key));
  return {
    ...analysis,
    matches: analysis.matches.filter((m) => visible.has(m.key)),
    likelyRootCauses: analysis.likelyRootCauses.filter((h) => visible.has(h.fromKey)),
  };
}

/** Same as getAnalysis but throws when the issue is not a nonconformance in the quality project. */
export async function requireAnalysis(deps: Deps, issueKey: string): Promise<Required<Pick<AnalysisView, 'nc' | 'analysis'>> & AnalysisView> {
  const view = await getAnalysis(deps, issueKey);
  if (!view.applicable || !view.nc || !view.analysis)
    throw new AppError(`${view.issueKey} is not in the quality project ${view.projectKey}. CAPA Copilot works on nonconformances there.`);
  return view as Required<Pick<AnalysisView, 'nc' | 'analysis'>> & AnalysisView;
}
