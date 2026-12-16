import type { Analysis, Nonconformance } from './types';
import { findSimilar, type FindOptions } from './similarity';
import { containmentPlan } from './containment';
import { rootCauseHypotheses } from './fishbone';

/** Bump when the analysis shape or scoring changes so cached results are recomputed. */
export const ANALYSIS_VERSION = 1;

/** One call used by the panel, the trigger and the Rovo actions, so all three agree. */
export function analyze(target: Nonconformance, corpus: Nonconformance[], now: Date, opts: FindOptions = {}): Analysis {
  const matches = findSimilar(target, corpus, opts);
  return {
    issueKey: target.key,
    computedAt: now.toISOString(),
    corpusSize: corpus.filter((c) => c.key !== target.key).length,
    matches,
    containment: containmentPlan(target),
    likelyRootCauses: rootCauseHypotheses(matches),
  };
}
