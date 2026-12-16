import { route } from '@forge/api';
import { adfToText, toNonconformance, type Nonconformance } from '../core';
import { expectJson, JSON_HEADERS, type Api } from './deps';

export const NC_FIELDS = ['summary', 'description', 'resolution', 'resolutiondate', 'created', 'updated', 'status', 'reporter', 'labels', 'project'];

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    resolution?: { name: string } | null;
    resolutiondate?: string | null;
    created?: string;
    updated?: string;
    status?: { name: string; statusCategory?: { key: string } };
    reporter?: { displayName?: string } | null;
    labels?: string[];
    project?: { key: string };
  };
}

export function issueToNc(issue: JiraIssue): Nonconformance {
  const f = issue.fields;
  const resolved = !!f.resolution || f.status?.statusCategory?.key === 'done';
  return toNonconformance({
    key: issue.key,
    summary: f.summary ?? '',
    descriptionText: adfToText(f.description),
    resolved,
    ...(f.created ? { created: f.created } : {}),
    ...(f.resolutiondate ? { resolvedAt: f.resolutiondate } : {}),
    ...(f.status?.name ? { status: f.status.name } : {}),
    ...(f.reporter?.displayName ? { reporter: f.reporter.displayName } : {}),
  });
}

export async function getIssue(api: Api, key: string): Promise<JiraIssue> {
  const res = await api.requestJira(route`/rest/api/3/issue/${key}?fields=${NC_FIELDS.join(',')}`, { headers: { Accept: 'application/json' } });
  return expectJson<JiraIssue>(res, `Reading ${key}`);
}

/** Enhanced JQL search with token paging, up to `max` issues. */
export async function searchIssues(api: Api, jql: string, fields: string[], max = 500): Promise<JiraIssue[]> {
  const out: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  do {
    const body: Record<string, unknown> = { jql, fields, maxResults: Math.min(100, max - out.length) };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const res = await api.requestJira(route`/rest/api/3/search/jql`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
    const page = await expectJson<{ issues?: JiraIssue[]; nextPageToken?: string }>(res, 'Jira search');
    out.push(...(page.issues ?? []));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && out.length < max);
  return out;
}

/** Quote a value for JQL. */
export function jqlString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Which of these keys the given identity can see (one JQL call). */
export async function visibleKeys(api: Api, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const issues = await searchIssues(api, `key in (${keys.map(jqlString).join(',')})`, ['summary'], keys.length);
  return new Set(issues.map((i) => i.key));
}
