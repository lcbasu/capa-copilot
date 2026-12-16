import { NC_LABEL, type Nonconformance } from '../core';
import type { Deps } from './deps';
import { getConfig } from './config';
import { issueToNc, jqlString, NC_FIELDS, searchIssues } from './jira';

/** Corpus cache lifetime. The trigger appends new issues, so this mostly covers edits and closures. */
export const CORPUS_TTL_MS = 15 * 60 * 1000;
/** Max issues kept (KVS values are capped at 240 KiB; a trimmed NC is ~0.5 KiB). */
export const CORPUS_MAX = 400;

export interface CorpusCache {
  projectKey: string;
  fetchedAt: string;
  items: Nonconformance[];
}

const corpusKey = (projectKey: string): string => `corpus:v1:${projectKey}`;

/** Drop the free-text description before caching: scoring only needs summary + structured fields. */
/** What the app keeps in Forge storage: no description and no person's name (no personal data stored). */
export function trim(nc: Nonconformance): Nonconformance {
  const kept: Nonconformance = { ...nc, description: '' };
  delete kept.reporter;
  return kept;
}

export function corpusJql(projectKey: string): string {
  return `project = ${jqlString(projectKey)} AND labels = ${jqlString(NC_LABEL)} ORDER BY created DESC`;
}

/** Load the project's nonconformances as the app (cached in KVS). */
export async function getCorpus(deps: Deps, opts: { refresh?: boolean } = {}): Promise<CorpusCache> {
  const { projectKey } = await getConfig(deps.store);
  const cached = await deps.store.get<CorpusCache>(corpusKey(projectKey));
  if (!opts.refresh && cached && deps.now().getTime() - Date.parse(cached.fetchedAt) < CORPUS_TTL_MS) return cached;
  const issues = await searchIssues(deps.app, corpusJql(projectKey), NC_FIELDS, CORPUS_MAX);
  const fresh: CorpusCache = { projectKey, fetchedAt: deps.now().toISOString(), items: issues.map((i) => trim(issueToNc(i))) };
  await deps.store.set(corpusKey(projectKey), fresh);
  deps.log?.('corpus refreshed', { projectKey, size: fresh.items.length });
  return fresh;
}

/** Insert or replace one NC in the cached corpus (used by the trigger). */
export async function upsertCorpus(deps: Deps, nc: Nonconformance): Promise<void> {
  const { projectKey } = await getConfig(deps.store);
  const cached = await deps.store.get<CorpusCache>(corpusKey(projectKey));
  if (!cached) return;
  const items = [trim(nc), ...cached.items.filter((i) => i.key !== nc.key)].slice(0, CORPUS_MAX);
  await deps.store.set(corpusKey(projectKey), { ...cached, items });
}

export async function invalidateCorpus(deps: Deps, projectKey: string): Promise<void> {
  await deps.store.delete(corpusKey(projectKey));
}
