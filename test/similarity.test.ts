import { describe, expect, it } from 'vitest';
import { WEIGHTS, cosine, findSimilar, fitTfIdf, keyOrder, partSignal, rootCauseSignal, stem, supplierSignal, tokenize, weightedScore, type Nonconformance } from '../src/core';

const nc = (key: string, o: Partial<Nonconformance> = {}): Nonconformance => ({ key, summary: '', description: '', resolved: false, ...o });

describe('similarity', () => {
  it('weights sum to 1 and match the plan', () => {
    expect(WEIGHTS).toEqual({ part: 0.35, text: 0.35, supplier: 0.2, rootCause: 0.1 });
    expect(WEIGHTS.part + WEIGHTS.text + WEIGHTS.supplier + WEIGHTS.rootCause).toBeCloseTo(1);
    expect(weightedScore({ part: 1, text: 1, supplier: 1, rootCause: 1 })).toBeCloseTo(1);
  });

  it('stems and tokenizes, dropping stopwords, numbers and short words', () => {
    expect(['burrs', 'cracked', 'scratching', 'boxes', 'glass', 'gas'].map(stem)).toEqual(['burr', 'crack', 'scratch', 'box', 'glass', 'gas']);
    expect(tokenize('The bore is 42.06 mm OVERSIZE on line 3')).toEqual(['bore', 'oversize']);
  });

  it('cosine is 1 for identical, 0 for disjoint or empty', () => {
    const m = fitTfIdf(['bore oversize', 'paint peel']);
    expect(cosine(m.vectorize('bore oversize'), m.vectorize('bore oversize'))).toBeCloseTo(1);
    expect(cosine(m.vectorize('bore'), m.vectorize('paint'))).toBe(0);
    expect(cosine(m.vectorize(''), m.vectorize('paint'))).toBe(0);
    expect(m.vectorize('unseen').get('unseen')).toBeGreaterThan(0);
  });

  it('part signal: number, family, none', () => {
    expect(partSignal(nc('a', { part: 'H-220 Housing' }), nc('b', { part: 'h-220 casting' }))).toBe(1);
    expect(partSignal(nc('a', { part: 'H-220', partFamily: 'Housing' }), nc('b', { part: 'H-200', partFamily: 'housing' }))).toBe(0.6);
    expect(partSignal(nc('a'), nc('b'))).toBe(0);
  });

  it('supplier signal: lot, supplier, none; root-cause signal', () => {
    expect(supplierSignal(nc('a', { supplierLot: 'L-1' }), nc('b', { supplierLot: 'l-1' }))).toBe(1);
    expect(supplierSignal(nc('a', { supplier: 'Apex', supplierLot: 'L-1' }), nc('b', { supplier: 'apex', supplierLot: 'L-2' }))).toBe(0.5);
    expect(supplierSignal(nc('a'), nc('b'))).toBe(0);
    expect(rootCauseSignal(nc('b', { resolved: true, rootCause: 'x' }))).toBe(1);
    expect(rootCauseSignal(nc('b', { resolved: false, rootCause: 'x' }))).toBe(0);
  });

  it('ranks deterministically, excludes self, applies threshold and limit, explains reasons', () => {
    const target = nc('Q-10', { summary: 'Bore oversize housing', part: 'H-100 Housing', partFamily: 'Housing', supplier: 'Apex', supplierLot: 'L-9' });
    const corpus = [
      target,
      nc('Q-2', { summary: 'Bore oversize housing', part: 'H-100 Housing', supplierLot: 'L-9', resolved: true, rootCause: 'worn bar', correctiveAction: 'tool life' }),
      nc('Q-11', { summary: 'Bore oversize housing', part: 'H-100 Housing', supplierLot: 'L-9', resolved: true, rootCause: 'worn bar' }),
      nc('Q-3', { summary: 'Paint peel', part: 'H-5 Housing', partFamily: 'Housing', supplier: 'Apex' }),
      nc('Q-4', { summary: 'Label wrong' }),
    ];
    const res = findSimilar(target, corpus, { limit: 5 });
    expect(res.map((r) => r.key)).toEqual(['Q-2', 'Q-11', 'Q-3']);
    expect(res[0]!.matchPercent).toBe(100);
    expect(res[0]!.reasons).toEqual(['same part H-100', 'similar defect words (100%)', 'same supplier lot L-9', 'closed with a recorded root cause']);
    expect(res[0]).toMatchObject({ rootCause: 'worn bar', correctiveAction: 'tool life', part: 'H-100 Housing', supplierLot: 'L-9' });
    expect(res[2]!.reasons).toEqual(['same part family (Housing)', 'same supplier Apex']);
    expect(findSimilar(target, corpus, { limit: 1 })).toHaveLength(1);
    expect(findSimilar(target, corpus, { minScore: 0.99 }).map((r) => r.key)).toEqual(['Q-2', 'Q-11']);
    expect(findSimilar(target, [target])).toEqual([]);
  });

  it('orders keys numerically', () => {
    expect(['Q-10', 'Q-9', 'Q-100'].sort(keyOrder)).toEqual(['Q-9', 'Q-10', 'Q-100']);
  });
});
