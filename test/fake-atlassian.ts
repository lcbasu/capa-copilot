import type { Route } from '@forge/api';
import type { Api, ApiResponse, RequestInitLike, Store } from '../src/backend/deps';

/** In-memory Jira + Confluence good enough to exercise the backend services. */
export interface FakeIssue {
  id: string;
  key: string;
  fields: Record<string, unknown> & { summary: string; labels: string[]; project: { key: string } };
}

export class FakeAtlassian {
  projects = new Set<string>();
  issues: FakeIssue[] = [];
  spaces: { id: string; key: string; name: string }[] = [];
  pages: { id: string; spaceId: string; title: string; body: string; status: string }[] = [];
  remoteLinks: { key: string; body: Record<string, unknown> }[] = [];
  issueLinks: Record<string, unknown>[] = [];
  calls: string[] = [];
  subtaskType = true;
  failDuedate = false;
  failPageCreate = 0;
  seq = 1;

  /** Keys hidden from the user identity (app sees everything). */
  hiddenFromUser = new Set<string>();

  api(asUser: boolean): Api {
    const handle = (path: Route, init?: RequestInitLike) => this.handle(path.value, init, asUser);
    return { requestJira: handle, requestConfluence: handle };
  }

  addIssue(project: string, summary: string, description: string, opts: { labels?: string[]; resolved?: boolean; updated?: string } = {}): FakeIssue {
    const n = this.seq++;
    const issue: FakeIssue = {
      id: String(10000 + n),
      key: `${project}-${n}`,
      fields: {
        summary,
        description: { type: 'doc', version: 1, content: description.split('\n').map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) },
        labels: opts.labels ?? [],
        project: { key: project },
        created: '2026-12-10T08:00:00.000+0000',
        updated: opts.updated ?? '2026-12-10T08:00:00.000+0000',
        status: opts.resolved ? { name: 'Done', statusCategory: { key: 'done' } } : { name: 'To Do', statusCategory: { key: 'new' } },
        resolution: opts.resolved ? { name: 'Done' } : null,
      },
    };
    this.issues.push(issue);
    return issue;
  }

  private res(status: number, body?: unknown): ApiResponse {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body ?? '')),
    };
  }

  private search(jql: string, asUser: boolean): FakeIssue[] {
    let list = this.issues.filter((i) => !(asUser && this.hiddenFromUser.has(i.key)));
    const proj = /project = "([^"]+)"/.exec(jql);
    if (proj) list = list.filter((i) => i.fields.project.key === proj[1]);
    const label = /labels = "([^"]+)"/.exec(jql);
    if (label) list = list.filter((i) => i.fields.labels.includes(label[1]!));
    const keys = /key in \(([^)]*)\)/.exec(jql);
    if (keys) {
      const set = new Set(keys[1]!.split(',').map((k) => k.trim().replace(/"/g, '')));
      list = list.filter((i) => set.has(i.key));
    }
    if (/ORDER BY created DESC/.test(jql)) list = [...list].reverse();
    return list;
  }

  async handle(path: string, init: RequestInitLike = {}, asUser: boolean): Promise<ApiResponse> {
    const method = init.method ?? 'GET';
    this.calls.push(`${asUser ? 'user' : 'app'} ${method} ${path}`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const url = new URL(path, 'https://fake.atlassian.net');
    const p = url.pathname;
    let m: RegExpExecArray | null;

    if (method === 'POST' && p === '/rest/api/3/search/jql') {
      const all = this.search(body.jql, asUser);
      const start = body.nextPageToken ? Number(body.nextPageToken) : 0;
      const page = all.slice(start, start + body.maxResults);
      const next = start + body.maxResults < all.length ? String(start + body.maxResults) : undefined;
      return this.res(200, { issues: page, ...(next ? { nextPageToken: next } : {}) });
    }
    if (method === 'GET' && (m = /^\/rest\/api\/3\/issue\/([A-Z0-9]+-\d+)$/.exec(p))) {
      const issue = this.issues.find((i) => i.key === m![1]);
      if (!issue || (asUser && this.hiddenFromUser.has(issue.key))) return this.res(404, { errorMessages: ['Issue does not exist'] });
      return this.res(200, issue);
    }
    if (method === 'GET' && (m = /^\/rest\/api\/3\/project\/([A-Z0-9]+)$/.exec(p))) return this.projects.has(m[1]!) ? this.res(200, { key: m[1] }) : this.res(404, 'No project');
    if (method === 'GET' && p === '/rest/api/3/myself') return this.res(200, { accountId: 'acc-1' });
    if (method === 'POST' && p === '/rest/api/3/project') {
      this.projects.add(body.key);
      return this.res(201, { key: body.key, id: 1 });
    }
    if (method === 'GET' && /^\/rest\/api\/3\/issue\/createmeta\/[A-Z0-9]+\/issuetypes$/.test(p)) {
      return this.res(200, { issueTypes: [{ id: '1', name: 'Task', subtask: false }, ...(this.subtaskType ? [{ id: '2', name: 'Sub-task', subtask: true }] : [])] });
    }
    if (method === 'POST' && p === '/rest/api/3/issue/bulk') {
      const updates = body.issueUpdates as { fields: Record<string, unknown> & { project: { key: string }; summary: string; labels?: string[] } }[];
      if (this.failDuedate && updates.some((u) => 'duedate' in u.fields)) return this.res(400, { issues: [], errors: [{ status: 400, elementErrors: { errors: { duedate: 'not on screen' } } }] });
      const created = updates.map((u) => {
        const i = this.addIssue(u.fields.project.key, u.fields.summary, '', { labels: u.fields.labels ?? [] });
        Object.assign(i.fields, u.fields);
        return { id: i.id, key: i.key };
      });
      return this.res(201, { issues: created, errors: [] });
    }
    if ((m = /^\/rest\/api\/3\/issue\/([A-Z0-9]+-\d+)\/transitions$/.exec(p))) {
      const issue = this.issues.find((i) => i.key === m![1])!;
      if (method === 'GET') return this.res(200, { transitions: [{ id: '11', to: { statusCategory: { key: 'indeterminate' } } }, { id: '31', to: { statusCategory: { key: 'done' } } }] });
      issue.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
      issue.fields.resolution = { name: 'Done' };
      return this.res(204);
    }
    if ((m = /^\/rest\/api\/3\/issue\/([A-Z0-9]+-\d+)\/remotelink$/.exec(p))) {
      const key = m[1]!;
      if (method === 'DELETE') {
        const gid = url.searchParams.get('globalId');
        const before = this.remoteLinks.length;
        this.remoteLinks = this.remoteLinks.filter((l) => !(l.key === key && l.body.globalId === gid));
        return this.res(before === this.remoteLinks.length ? 404 : 204);
      }
      // Jira upserts by globalId.
      this.remoteLinks = this.remoteLinks.filter((l) => !(l.key === key && body.globalId && l.body.globalId === body.globalId));
      this.remoteLinks.push({ key, body });
      return this.res(201, { id: 1 });
    }
    if (method === 'POST' && p === '/rest/api/3/issueLink') {
      this.issueLinks.push(body);
      return this.res(201);
    }
    if (method === 'GET' && p === '/wiki/api/v2/spaces') {
      const key = url.searchParams.get('keys');
      return this.res(200, { results: this.spaces.filter((s) => s.key === key), _links: { base: 'https://fake.atlassian.net/wiki' } });
    }
    if (method === 'POST' && p === '/wiki/api/v2/spaces') {
      const s = { id: String(900 + this.spaces.length), key: body.key, name: body.name };
      this.spaces.push(s);
      return this.res(200, s);
    }
    if (method === 'POST' && p === '/wiki/api/v2/pages') {
      if (this.failPageCreate > 0 || this.pages.some((x) => x.title === body.title && x.spaceId === body.spaceId)) {
        this.failPageCreate = Math.max(0, this.failPageCreate - 1);
        return this.res(400, 'A page with this title already exists');
      }
      const page = { id: String(5000 + this.pages.length), spaceId: body.spaceId, title: body.title, body: body.body.value, status: 'current' };
      this.pages.push(page);
      return this.res(200, { id: page.id, title: page.title, _links: { webui: `/spaces/QUAL/pages/${page.id}`, base: 'https://fake.atlassian.net/wiki' } });
    }
    if (method === 'GET' && (m = /^\/wiki\/api\/v2\/pages\/(\d+)$/.exec(p))) {
      const page = this.pages.find((x) => x.id === m![1]);
      return page ? this.res(200, page) : this.res(404);
    }
    if (method === 'GET' && (m = /^\/wiki\/api\/v2\/spaces\/(\d+)\/pages$/.exec(p))) {
      const title = url.searchParams.get('title');
      const status = url.searchParams.get('status');
      return this.res(200, { results: this.pages.filter((x) => x.spaceId === m![1] && x.title === title && (!status || x.status === status)).map((x) => ({ id: x.id, title: x.title })) });
    }
    return this.res(500, `fake: unhandled ${method} ${path}`);
  }
}

export function memoryStore(): Store & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    async get<T>(k: string) {
      return data.get(k) as T | undefined;
    },
    async set<T>(k: string, v: T) {
      data.set(k, JSON.parse(JSON.stringify(v)));
    },
    async delete(k: string) {
      data.delete(k);
    },
  };
}
