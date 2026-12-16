import { analyze } from '../core';
import type { Deps } from './deps';
import { analysisKey, cacheEntry } from './analysis-service';
import { getConfig } from './config';
import { getCorpus, upsertCorpus } from './corpus';
import { getIssue, issueToNc } from './jira';

export interface IssueEvent {
  issue?: { key?: string; fields?: { project?: { key?: string } } };
}

export type TriggerOutcome = 'no-key' | 'other-project' | 'skipped-label' | 'analysed';

/** Analyse a newly created nonconformance and cache the result (runs as the app). */
export async function handleIssueCreated(deps: Deps, event: IssueEvent): Promise<TriggerOutcome> {
  const key = event.issue?.key;
  if (!key) return 'no-key';
  const { projectKey } = await getConfig(deps.store);
  const eventProject = event.issue?.fields?.project?.key;
  if (eventProject && eventProject !== projectKey) return 'other-project';
  const issue = await getIssue(deps.app, key);
  if (issue.fields.project?.key !== projectKey) return 'other-project';
  const labels = issue.fields.labels ?? [];
  // CAPA sub-tasks and the bulk-loaded sample history (labels capa-demo-r01…, capa-demo-o01…) are not new nonconformances.
  if (labels.includes('capa-action') || labels.some((l) => /^capa-demo-[ro]\d+$/.test(l))) return 'skipped-label';
  const nc = issueToNc(issue);
  await upsertCorpus(deps, nc);
  const corpus = await getCorpus(deps);
  const analysis = analyze(nc, corpus.items, deps.now());
  await deps.store.set(analysisKey(key), cacheEntry(analysis, corpus.fetchedAt, projectKey, issue.fields.updated));
  const top = analysis.matches[0];
  deps.log?.('trigger: analysis cached', {
    issueKey: key,
    matches: analysis.matches.length,
    top: top ? `${top.key} ${top.matchPercent}%` : 'none',
    containment: analysis.containment.headline,
  });
  return 'analysed';
}
