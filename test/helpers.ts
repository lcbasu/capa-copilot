import { SAMPLE_CASES, sampleDescription, toNonconformance, type Nonconformance } from '../src/core';

/** Sample cases as Nonconformances, keyed by sample id (as the parser would read them from Jira). */
export function sampleCorpus(): Nonconformance[] {
  return SAMPLE_CASES.map((c) =>
    toNonconformance({ key: c.id, summary: c.summary, descriptionText: sampleDescription(c), resolved: c.resolved, created: '2026-12-10T08:00:00.000Z' }),
  );
}
