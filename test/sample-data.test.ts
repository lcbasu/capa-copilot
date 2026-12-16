import { describe, expect, it } from 'vitest';
import { SAMPLE_CASES, analyze, sampleLabel, DEMO_BANNER, findSimilar } from '../src/core';
import { sampleCorpus } from './helpers';

describe('sample plant data', () => {
  it('has 40 resolved and 5 open cases with unique ids', () => {
    expect(SAMPLE_CASES.filter((c) => c.resolved)).toHaveLength(40);
    expect(SAMPLE_CASES.filter((c) => !c.resolved)).toHaveLength(5);
    expect(new Set(SAMPLE_CASES.map((c) => c.id)).size).toBe(45);
    expect(new Set(SAMPLE_CASES.map(sampleLabel)).size).toBe(45);
  });

  it('every resolved case has a root cause and a corrective action; open cases have neither', () => {
    for (const c of SAMPLE_CASES) {
      if (c.resolved) {
        expect(c.rootCause, c.id).toBeTruthy();
        expect(c.correctiveAction, c.id).toBeTruthy();
      } else {
        expect(c.rootCause).toBeUndefined();
        expect(c.twin).toMatch(/^R\d\d$/);
      }
    }
  });

  it('parses back every structured field from the description', () => {
    const corpus = sampleCorpus();
    for (const nc of corpus) {
      const c = SAMPLE_CASES.find((s) => s.id === nc.key)!;
      expect(nc.description.startsWith(DEMO_BANNER)).toBe(true);
      expect(nc.part).toBe(c.part);
      expect(nc.severity).toBe(c.severity);
      expect(nc.supplierLot).toBe(c.supplierLot);
      expect(nc.rootCause).toBe(c.rootCause);
    }
  });

  it.each(SAMPLE_CASES.filter((c) => !c.resolved).map((c) => [c.id, c.twin!]))('top match for %s is its planted twin %s', (id, twin) => {
    const corpus = sampleCorpus();
    const target = corpus.find((c) => c.key === id)!;
    const matches = findSimilar(target, corpus);
    expect(matches[0]!.key).toBe(twin);
    expect(matches[0]!.matchPercent).toBeGreaterThanOrEqual(75);
    // the twin is clearly ahead of the runner-up
    expect(matches[0]!.score - (matches[1]?.score ?? 0)).toBeGreaterThan(0.05);
  });

  it('analysis for the H-220 bore case carries the twin fix and a 24 h containment', () => {
    const corpus = sampleCorpus();
    const a = analyze(corpus.find((c) => c.key === 'O01')!, corpus, new Date('2026-12-16T00:00:00Z'));
    expect(a.matches[0]!.rootCause).toMatch(/boring bar/);
    expect(a.matches[0]!.correctiveAction).toMatch(/1,200 parts/);
    expect(a.containment.dueHours).toBe(24);
    expect(a.containment.headline).toBe('Containment due in 24 h: quarantine lot L-0912, 100% inspect WIP');
    expect(a.corpusSize).toBe(44);
  });
});
