import type { FishboneCategory, RootCauseHypothesis, SimilarCase } from './types';

/**
 * Ishikawa (6M) categories with the word stems that place a root cause in each.
 * Stems match at a word start ("calibrat" matches "calibration" but not "miscalibrated").
 * Order is the tie-break priority.
 */
export const FISHBONE: { category: FishboneCategory; words: string[] }[] = [
  { category: 'Measurement', words: ['gauge', 'gage', 'calibrat', 'cmm', 'measur', 'inspection', 'probe', 'micrometer', 'sampling'] },
  { category: 'Material', words: ['lot', 'casting', 'porosity', 'hardness', 'alloy', 'resin', 'material', 'supplier', 'raw', 'coil', 'powder', 'regrind', 'cold shut', 'shrinkage', 'plating'] },
  { category: 'Machine', words: ['tool', 'wear', 'worn', 'spindle', 'fixture', 'machine', 'coolant', 'insert', 'die', 'mold', 'mould', 'nozzle', 'bearing', 'clamp', 'wheel', 'dresser', 'grinder', 'hob', 'centre', 'furnace', 'controller', 'feeder', 'conveyor', 'hook', 'brush', 'dosing', 'tap', 'vibration'] },
  { category: 'Method', words: ['procedure', 'setup', 'set-up', 'instruction', 'sequence', 'parameter', 'program', 'reprogram', 'cycle', 'recipe', 'changeover', 'packaging', 'packed', 'handling', 'handled', 'revision', 'label', 'offset', 'wrong', 'picked', 'titration', 'schedule'] },
  { category: 'Man', words: ['operator', 'training', 'trained', 'skill', 'shift', 'manual', 'human'] },
  { category: 'Environment', words: ['temperature', 'humid', 'contamination', 'dust', 'ambient', 'storage', 'moisture'] },
];

const STEM_RE = new Map(FISHBONE.flatMap(({ words }) => words.map((w) => [w, new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}`)] as const)));

/** Place a root-cause statement in a fishbone category by stem count (ties: list order). */
export function classifyRootCause(text: string): FishboneCategory {
  const t = text.toLowerCase();
  let best: FishboneCategory = 'Method';
  let bestCount = 0;
  for (const { category, words } of FISHBONE) {
    const count = words.filter((w) => STEM_RE.get(w)!.test(t)).length;
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

/**
 * A match is relevant evidence for root cause and fix only if the defect itself is alike
 * (defect words overlap) or the case is a near-twin overall. Same part or lot alone is not
 * enough: a burr on the same casting says nothing about an oversize bore.
 */
export const RELEVANT_TEXT = 0.25;
export const RELEVANT_SCORE = 0.75;

export function isRelevant(m: SimilarCase): boolean {
  return m.signals.text >= RELEVANT_TEXT || m.score >= RELEVANT_SCORE;
}

/** Root-cause hypotheses from relevant similar cases, highest match first. */
export function rootCauseHypotheses(matches: SimilarCase[]): RootCauseHypothesis[] {
  return matches
    .filter((m) => m.rootCause && isRelevant(m))
    .map((m) => ({ category: classifyRootCause(m.rootCause!), cause: m.rootCause!, fromKey: m.key, matchPercent: m.matchPercent }));
}
