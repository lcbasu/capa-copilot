import type { FishboneCategory, RootCauseHypothesis, SimilarCase } from './types';

/** Ishikawa (6M) categories with the words that place a root cause in each. Order = priority on ties. */
export const FISHBONE: { category: FishboneCategory; words: string[] }[] = [
  { category: 'Measurement', words: ['gauge', 'gage', 'calibrat', 'cmm', 'measur', 'inspection', 'probe', 'micrometer', 'sampling'] },
  { category: 'Material', words: ['lot', 'casting', 'porosity', 'hardness', 'alloy', 'resin', 'material', 'supplier', 'raw', 'heat treat', 'coating thickness', 'bar stock'] },
  { category: 'Machine', words: ['tool', 'wear', 'worn', 'spindle', 'fixture', 'machine', 'coolant', 'insert', 'die', 'mold', 'nozzle', 'press', 'robot', 'bearing', 'clamp'] },
  { category: 'Method', words: ['procedure', 'setup', 'set-up', 'torque', 'instruction', 'sequence', 'parameter', 'program', 'cycle', 'recipe', 'changeover', 'packaging', 'handling'] },
  { category: 'Man', words: ['operator', 'training', 'trained', 'skill', 'shift', 'manual', 'human'] },
  { category: 'Environment', words: ['temperature', 'humidity', 'contamination', 'dust', 'ambient', 'storage', 'moisture'] },
];

/** Place a root-cause statement in a fishbone category by keyword count (ties: list order). */
export function classifyRootCause(text: string): FishboneCategory {
  const t = text.toLowerCase();
  let best: FishboneCategory = 'Method';
  let bestCount = 0;
  for (const { category, words } of FISHBONE) {
    const count = words.filter((w) => t.includes(w)).length;
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

/** Root-cause hypotheses from similar cases, highest match first. */
export function rootCauseHypotheses(matches: SimilarCase[]): RootCauseHypothesis[] {
  return matches
    .filter((m) => m.rootCause)
    .map((m) => ({ category: classifyRootCause(m.rootCause!), cause: m.rootCause!, fromKey: m.key, matchPercent: m.matchPercent }));
}
