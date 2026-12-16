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
}

interface CachedAnalysis {
  analysis: Analysis;
  issueUpdated?: string;
  corpusFetchedAt: string;
}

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
export async function getAnalysis(deps: Deps, issueKey: string, opts: { refresh?: boolean } = {}): Promise<AnalysisView> {
  const key = assertIssueKey(issueKey);
  const { projectKey } = await getConfig(deps.store);
  const issue = await getIssue(deps.user ?? deps.app, key);
  if (issue.fields.project?.key !== projectKey) return { issueKey: key, projectKey, applicable: false };

  const nc = issueToNc(issue);
  const corpus = await getCorpus(deps, opts);
  const cached = await deps.store.get<CachedAnalysis>(analysisKey(key));
  let analysis: Analysis;
  let fromCache = false;
  if (!opts.refresh && cached && cached.issueUpdated === issue.fields.updated && cached.corpusFetchedAt === corpus.fetchedAt) {
    analysis = cached.analysis;
    fromCache = true;
  } else {
    analysis = analyze(nc, corpus.items, deps.now());
    const entry: CachedAnalysis = { analysis, corpusFetchedAt: corpus.fetchedAt };
    if (issue.fields.updated) entry.issueUpdated = issue.fields.updated;
    await deps.store.set(analysisKey(key), entry);
  }

  // The corpus is read as the app; only show a user the past cases they can open.
  if (deps.user && analysis.matches.length) {
    const visible = await visibleKeys(deps.user, analysis.matches.map((m) => m.key));
    analysis = {
      ...analysis,
      matches: analysis.matches.filter((m) => visible.has(m.key)),
      likelyRootCauses: analysis.likelyRootCauses.filter((h) => visible.has(h.fromKey)),
    };
  }
  return { issueKey: key, projectKey, applicable: true, nc, analysis, cached: fromCache };
}

/** Same as getAnalysis but throws when the issue is not a nonconformance in the quality project. */
export async function requireAnalysis(deps: Deps, issueKey: string): Promise<Required<Pick<AnalysisView, 'nc' | 'analysis'>> & AnalysisView> {
  const view = await getAnalysis(deps, issueKey);
  if (!view.applicable || !view.nc || !view.analysis)
    throw new AppError(`${view.issueKey} is not in the quality project ${view.projectKey}. CAPA Copilot works on nonconformances there.`);
  return view as Required<Pick<AnalysisView, 'nc' | 'analysis'>> & AnalysisView;
}
