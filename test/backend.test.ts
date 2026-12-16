import { beforeEach, describe, expect, it } from 'vitest';
import { FakeAtlassian, memoryStore } from './fake-atlassian';
import type { Deps } from '../src/backend/deps';
import { AppError } from '../src/backend/deps';
import { closeSampleIssues, CLOSE_CHUNK, CREATE_CHUNK, loadAllSampleData, sampleDataStep, type LoadStep } from '../src/backend/loader';
import { getAnalysis, assertIssueKey } from '../src/backend/analysis-service';
import { createCapaTasks, draftEightD, supplierHistoryFor } from '../src/backend/capa-service';
import { handleIssueCreated } from '../src/backend/trigger';
import { getConfig } from '../src/backend/config';
import { SAMPLE_CASES, sampleLabel } from '../src/core';

const NOW = new Date('2026-12-16T09:00:00Z');

/** Load like the admin page does: one bounded step per call until finished. */
async function loadSampleData(deps: Deps, input: { projectKey?: string; siteUrl?: string }) {
  const steps: LoadStep[] = [];
  const last = await loadAllSampleData(deps, input, (s) => steps.push(s));
  return { ...last.result!, steps };
}

function setup() {
  const fake = new FakeAtlassian();
  const store = memoryStore();
  const logs: string[] = [];
  const deps: Deps = { user: fake.api(true), app: fake.api(false), store, now: () => NOW, log: (m) => logs.push(m) };
  const appOnly: Deps = { app: fake.api(false), store, now: () => NOW, log: (m) => logs.push(m) };
  return { fake, store, deps, appOnly, logs };
}

const keyOf = (fake: FakeAtlassian, sampleId: string): string => {
  const c = SAMPLE_CASES.find((s) => s.id === sampleId)!;
  return fake.issues.find((i) => i.fields.labels.includes(sampleLabel(c)))!.key;
};

describe('sample data loader', () => {
  it('runs bounded steps: project, 3 create batches, 4 close batches, done; second run adds nothing', async () => {
    const { fake, deps, store } = setup();
    const r = await loadSampleData(deps, { siteUrl: 'https://fake.atlassian.net' });
    expect(r.steps.map((s) => s.phase)).toEqual(['project', 'create', 'create', 'create', 'close', 'close', 'close', 'close', 'done']);
    expect(r).toMatchObject({ projectKey: 'QUAL', issues: 45, closed: 40, spaceKey: 'QUAL', spaceCreated: true });
    expect(r.openIssues).toHaveLength(5);
    const bulkSizes = fake.calls.filter((c) => c.includes('/issue/bulk')).length;
    expect(bulkSizes).toBe(Math.ceil(45 / CREATE_CHUNK));
    expect(fake.issues.filter((i) => (i.fields.resolution as unknown) !== null)).toHaveLength(40);
    expect(await getConfig(store)).toEqual({ projectKey: 'QUAL', spaceId: '900', spaceKey: 'QUAL', siteUrl: 'https://fake.atlassian.net' });

    const again = await loadSampleData(deps, {});
    expect(again.steps.map((s) => s.phase)).toEqual(['done']);
    expect(again).toMatchObject({ issues: 45, closed: 40, spaceCreated: false });
    expect(fake.issues).toHaveLength(45);
  });

  it('trusts client state over a lagging search index, so nothing is created twice', async () => {
    const { fake, deps } = setup();
    fake.projects.add('QUAL');
    const first = await sampleDataStep(deps, {});
    expect(first.phase).toBe('create');
    const createdKeys = Object.values(first.state.known!);
    // Simulate index lag: the new issues are invisible to search on the next step.
    const lagging = fake.issues.splice(0);
    const second = await sampleDataStep(deps, { state: first.state });
    fake.issues.unshift(...lagging);
    expect(second.phase).toBe('create');
    expect(Object.keys(second.state.known!)).toHaveLength(2 * CREATE_CHUNK);
    expect(Object.values(second.state.known!)).toEqual(expect.arrayContaining(createdKeys));
  });

  it('fills in only missing sample issues and rejects bad keys or no user', async () => {
    const { fake, deps, appOnly } = setup();
    await loadSampleData(deps, { projectKey: 'qual' });
    fake.issues = fake.issues.filter((i) => !i.fields.labels.includes('capa-demo-r01'));
    const r = await loadSampleData(deps, {});
    expect(r.steps.map((s) => s.phase)).toEqual(['create', 'close', 'done']);
    expect(fake.issues).toHaveLength(45);
    await expect(loadSampleData(deps, { projectKey: 'bad key!' })).rejects.toThrow(AppError);
    await expect(loadSampleData(appOnly, {})).rejects.toThrow(/signed-in admin/);
    await expect(closeSampleIssues(appOnly, ['QUAL-1'])).rejects.toThrow(/signed-in admin/);
    expect(await closeSampleIssues(deps, ['not a key'])).toEqual({ closed: 0, failed: [] });
  });

  it('closes at most one chunk per call with one shared transitions lookup', async () => {
    const { fake, deps } = setup();
    fake.projects.add('QUAL');
    let s = await sampleDataStep(deps, {});
    while (s.phase === 'create') s = await sampleDataStep(deps, { state: s.state });
    expect(s.phase).toBe('close');
    const pending = fake.issues.filter((i) => (i.fields.resolution as unknown) === null).map((i) => i.key);
    fake.calls = [];
    const c = await closeSampleIssues(deps, pending);
    expect(c).toEqual({ closed: CLOSE_CHUNK, failed: [] });
    expect(fake.calls.filter((x) => x.includes('GET') && x.includes('/transitions'))).toHaveLength(1);
  });
});

describe('analysis service, panel and trigger', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(async () => {
    ctx = setup();
    await loadSampleData(ctx.deps, { siteUrl: 'https://fake.atlassian.net' });
  });

  it('top match for every open sample issue is its planted twin, read through Jira REST', async () => {
    for (const c of SAMPLE_CASES.filter((s) => !s.resolved)) {
      const view = await getAnalysis(ctx.deps, keyOf(ctx.fake, c.id));
      expect(view.applicable).toBe(true);
      expect(view.analysis!.matches[0]!.key).toBe(keyOf(ctx.fake, c.twin!));
    }
  });

  it('serves the cached analysis on the second view and recomputes on refresh or edit', async () => {
    const key = keyOf(ctx.fake, 'O01');
    expect((await getAnalysis(ctx.deps, key)).cached).toBe(false);
    expect((await getAnalysis(ctx.deps, key)).cached).toBe(true);
    expect((await getAnalysis(ctx.deps, key, { refresh: true })).cached).toBe(false);
    ctx.fake.issues.find((i) => i.key === key)!.fields.updated = '2026-12-16T10:00:00.000+0000';
    expect((await getAnalysis(ctx.deps, key)).cached).toBe(false);
  });

  it('fast path answers from KVS only (plus one visibility search) and flags it for revalidation', async () => {
    const key = keyOf(ctx.fake, 'O02');
    const miss = await getAnalysis(ctx.deps, key, { fast: true });
    expect(miss).toMatchObject({ cached: false });
    expect(miss.unverified).toBeUndefined();
    ctx.fake.calls = [];
    const hit = await getAnalysis(ctx.deps, key, { fast: true });
    expect(hit).toMatchObject({ cached: true, unverified: true, applicable: true });
    expect(hit.analysis!.matches[0]!.key).toBe(keyOf(ctx.fake, 'R05'));
    expect(ctx.fake.calls).toEqual(['user POST /rest/api/3/search/jql']);
    // an old entry or a different quality project falls back to the full path
    ctx.store.data.set('config:v1', { ...(await getConfig(ctx.store)), projectKey: 'OTHER' });
    expect((await getAnalysis(ctx.deps, key, { fast: true })).applicable).toBe(false);
  });

  it('hides past cases the user cannot open', async () => {
    const key = keyOf(ctx.fake, 'O01');
    const twin = keyOf(ctx.fake, 'R01');
    ctx.fake.hiddenFromUser.add(twin);
    const view = await getAnalysis(ctx.deps, key);
    expect(view.analysis!.matches.map((m) => m.key)).not.toContain(twin);
    expect(view.analysis!.likelyRootCauses.map((h) => h.fromKey)).not.toContain(twin);
  });

  it('is not applicable outside the quality project and validates keys', async () => {
    const other = ctx.fake.addIssue('ENG', 'Unrelated', '');
    expect((await getAnalysis(ctx.deps, other.key)).applicable).toBe(false);
    expect(() => assertIssueKey('nope')).toThrow(AppError);
    expect(assertIssueKey(' qual-12 ')).toBe('QUAL-12');
  });

  it('trigger analyses a new nonconformance and skips other projects, sub-tasks and demo history', async () => {
    const created = ctx.fake.addIssue('QUAL', 'Bore oversize on housing H-220 after insert change', 'Part: H-220 Housing\nLine: Line 3 (CNC)\nSeverity: Major\nDefect: Main bore diameter oversize, diameter grows across the shift', { labels: ['nonconformance'] });
    await getAnalysis(ctx.deps, keyOf(ctx.fake, 'O01')); // warm the corpus cache
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: created.key, fields: { project: { key: 'QUAL' } } } })).toBe('analysed');
    expect(ctx.logs).toContain('trigger: analysis cached');
    const view = await getAnalysis(ctx.deps, created.key);
    expect(view.cached).toBe(true);
    expect(view.analysis!.matches[0]!.key).toBe(keyOf(ctx.fake, 'R01'));

    expect(await handleIssueCreated(ctx.appOnly, {})).toBe('no-key');
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: 'ENG-1', fields: { project: { key: 'ENG' } } } })).toBe('other-project');
    const eng = ctx.fake.addIssue('ENG', 'x', '');
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: eng.key } })).toBe('other-project');
    const sub = ctx.fake.addIssue('QUAL', 'task', '', { labels: ['capa-action'] });
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: sub.key } })).toBe('skipped-label');
    const history = ctx.fake.addIssue('QUAL', 'old', '', { labels: ['capa-demo', 'nonconformance', 'capa-demo-r07'] });
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: history.key } })).toBe('skipped-label');
    // a hand-made demo nonconformance (capa-demo, no sample id) is analysed
    const demo = ctx.fake.addIssue('QUAL', 'Paint peeling on cover C-305', 'Part: C-305 Cover\nDefect: paint peels at cross-hatch test', { labels: ['capa-demo', 'nonconformance'] });
    expect(await handleIssueCreated(ctx.appOnly, { issue: { key: demo.key } })).toBe('analysed');
  });
});

describe('8D page and CAPA tasks', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(async () => {
    ctx = setup();
    await loadSampleData(ctx.deps, { siteUrl: 'https://fake.atlassian.net' });
  });

  it('creates the 8D page once, linked both ways', async () => {
    const key = keyOf(ctx.fake, 'O01');
    const r = await draftEightD(ctx.deps, key);
    expect(r).toMatchObject({ issueKey: key, created: true, url: `https://fake.atlassian.net/wiki/spaces/QUAL/pages/${r.pageId}` });
    const page = ctx.fake.pages[0]!;
    expect(page.title).toBe(`8D ${key}: Bore diameter out of tolerance, housing H-220, line 3`);
    expect(page.body).toContain(`<a href="https://fake.atlassian.net/browse/${key}">${key}</a>`);
    expect(page.body).toContain('<h2>D8 Recognize the team and close</h2>');
    expect(ctx.fake.remoteLinks).toEqual([{ key, body: expect.objectContaining({ relationship: '8D report', object: expect.objectContaining({ url: r.url }) }) }]);
    const again = await draftEightD(ctx.deps, key);
    expect(again).toMatchObject({ pageId: r.pageId, created: false });
    expect(ctx.fake.pages).toHaveLength(1);
  });

  it('reuses an existing page with the same title; needs a space and a user', async () => {
    const key = keyOf(ctx.fake, 'O02');
    await draftEightD(ctx.deps, key);
    ctx.store.data.delete(`8d:${key}`);
    ctx.fake.failPageCreate = 1;
    const r = await draftEightD(ctx.deps, key);
    expect(ctx.fake.pages).toHaveLength(1);
    expect(r.pageId).toBe(ctx.fake.pages[0]!.id);
    await expect(draftEightD(ctx.appOnly, key)).rejects.toThrow(/signed-in user/);
    ctx.store.data.set('config:v1', { projectKey: 'QUAL' });
    ctx.fake.spaces = [];
    await expect(draftEightD(ctx.deps, keyOf(ctx.fake, 'O03'))).rejects.toThrow(/No Confluence space/);
  });

  it('creates CAPA sub-tasks once, with due dates, retrying without them when the screen rejects it', async () => {
    const key = keyOf(ctx.fake, 'O01');
    ctx.fake.failDuedate = true;
    const r = await createCapaTasks(ctx.deps, key);
    expect(r.created).toBe(true);
    expect(r.tasks.map((t) => t.summary.slice(0, 4))).toEqual(['[D3]', '[D4]', '[D5]', '[D5]', '[D6]', '[D7]']);
    const sub = ctx.fake.issues.find((i) => i.key === r.tasks[0]!.key)!;
    expect(sub.fields.parent).toEqual({ key });
    expect(sub.fields.labels).toEqual(['capa-action']);
    expect(sub.fields.duedate).toBeUndefined();
    expect((await createCapaTasks(ctx.deps, key)).created).toBe(false);
  });

  it('a trashed 8D page does not count: drafts a new one and replaces the cached id and the remote link', async () => {
    const key = keyOf(ctx.fake, 'O03');
    const first = await draftEightD(ctx.deps, key);
    // Simulate a link written by the previous version (keyed by page id) as well.
    ctx.fake.remoteLinks = [{ key, body: { globalId: `capa-copilot-8d-${first.pageId}`, object: { url: first.url } } }];
    ctx.fake.pages[0]!.status = 'trashed';
    const second = await draftEightD(ctx.deps, key);
    expect(second.created).toBe(true);
    expect(second.pageId).not.toBe(first.pageId);
    expect(second.title).toMatch(/^8D .* \(2026-12-16 09:00 UTC\)$/); // old title still held by the trashed page
    expect((await ctx.store.get<{ pageId: string }>(`8d:${key}`))!.pageId).toBe(second.pageId);
    const links = ctx.fake.remoteLinks.filter((l) => l.key === key);
    expect(links).toHaveLength(1);
    expect(links[0]!.body).toMatchObject({ globalId: `capa-copilot-8d:${key}`, object: expect.objectContaining({ url: second.url }) });
    // a live page is reused
    expect((await draftEightD(ctx.deps, key)).created).toBe(false);
  });

  it('finds the QUAL space and site URL when the admin loader never ran in this install', async () => {
    ctx.store.data.set('config:v1', { projectKey: 'QUAL' });
    const r = await draftEightD(ctx.deps, keyOf(ctx.fake, 'O04'));
    expect(r.created).toBe(true);
    expect(await getConfig(ctx.store)).toMatchObject({ spaceId: '900', spaceKey: 'QUAL', siteUrl: 'https://fake.atlassian.net' });
  });

  it('links tasks when the project has no sub-task type', async () => {
    ctx.fake.subtaskType = false;
    const key = keyOf(ctx.fake, 'O04');
    const r = await createCapaTasks(ctx.deps, key);
    const t = ctx.fake.issues.find((i) => i.key === r.tasks[0]!.key)!;
    expect(t.fields.parent).toBeUndefined();
    expect(t.fields.duedate).toBe('2026-12-17');
    expect(ctx.fake.issueLinks).toHaveLength(r.tasks.length);
  });

  it('supplier history by lot, by issue, and filtered by visibility', async () => {
    const byLot = await supplierHistoryFor(ctx.deps, { supplierLot: 'L-0912' });
    expect(byLot.total).toBe(3);
    const byIssue = await supplierHistoryFor(ctx.deps, { issueKey: keyOf(ctx.fake, 'O01') });
    expect(byIssue.issues.map((i) => i.key)).toEqual([keyOf(ctx.fake, 'O05'), keyOf(ctx.fake, 'R03')]);
    expect(byIssue).toMatchObject({ open: 1, closed: 1 });
    ctx.fake.hiddenFromUser.add(keyOf(ctx.fake, 'R03'));
    expect((await supplierHistoryFor(ctx.deps, { supplierLot: 'L-0912' })).total).toBe(2);
    expect((await supplierHistoryFor(ctx.appOnly, { supplierLot: 'L-0912' })).total).toBe(3);
  });
});

describe('stored data', () => {
  it('keeps no person name and no description in the stored corpus', async () => {
    const { trim } = await import('../src/backend/corpus');
    const kept = trim({ key: 'QUAL-1', summary: 's', description: 'long text', reporter: 'Jane Doe' } as never);
    expect(kept).not.toHaveProperty('reporter');
    expect((kept as { description: string }).description).toBe('');
    expect(JSON.stringify(kept)).not.toContain('Jane Doe');
  });
});
