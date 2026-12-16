import { describe, expect, it } from 'vitest';
import { CONTAINMENT_HOURS, RELEVANT_SCORE, RELEVANT_TEXT, classifyRootCause, containmentPlan, isRelevant, rootCauseHypotheses, type Nonconformance, type SimilarCase } from '../src/core';

const nc = (o: Partial<Nonconformance> = {}): Nonconformance => ({ key: 'Q-1', summary: 's', description: '', resolved: false, ...o });

describe('containment', () => {
  it('maps severity to due hours', () => {
    expect(CONTAINMENT_HOURS).toEqual({ Critical: 4, Major: 24, Minor: 72 });
  });

  it('critical: stop line, customer notice, due time from created', () => {
    const p = containmentPlan(nc({ severity: 'Critical', line: 'Line 3', supplier: 'Apex', supplierLot: 'L-9', part: 'H-1', created: '2026-12-16T10:00:00.000Z' }));
    expect(p.dueHours).toBe(4);
    expect(p.dueAt).toBe('2026-12-16T14:00:00.000Z');
    expect(p.headline).toBe('Containment due in 4 h: stop Line 3, quarantine lot L-9');
    expect(p.actions.map((a) => a.id)).toEqual(['stop', 'quarantine', 'inspect-wip', 'finished-goods', 'customer', 'supplier', 'verify']);
    expect(p.actions[0]!.text).toContain('on Line 3');
  });

  it('minor without supplier: no finished goods sort or supplier notice; defaults', () => {
    const p = containmentPlan(nc({ severity: 'Minor', created: 'not a date' }));
    expect(p.dueAt).toBeUndefined();
    expect(p.headline).toBe('Containment due in 72 h: quarantine suspect material, 100% inspect WIP');
    expect(p.actions.map((a) => a.id)).toEqual(['quarantine', 'inspect-wip', 'verify']);
  });

  it('defaults to Major; critical without line; supplier without lot', () => {
    expect(containmentPlan(nc()).severity).toBe('Major');
    expect(containmentPlan(nc({ severity: 'Critical' })).headline).toBe('Containment due in 4 h: stop the line, quarantine suspect material');
    expect(containmentPlan(nc({ supplier: 'Apex' })).actions.find((a) => a.id === 'supplier')!.text).toBe('Notify Apex and request their containment for the same lot');
    expect(containmentPlan(nc({ supplierLot: 'L-1' })).actions.find((a) => a.id === 'supplier')!.text).toContain('the supplier');
  });
});

describe('fishbone', () => {
  it('classifies root causes into 6M', () => {
    expect(classifyRootCause('Worn boring bar insert; no tool-life limit')).toBe('Machine');
    expect(classifyRootCause('Air gauge master out of calibration')).toBe('Measurement');
    expect(classifyRootCause('Supplier skipped degassing on the casting lot')).toBe('Material');
    expect(classifyRootCause('Operator not trained')).toBe('Man');
    expect(classifyRootCause('High humidity in storage')).toBe('Environment');
    expect(classifyRootCause('Something unclear')).toBe('Method');
  });

  it('builds hypotheses only from relevant matches with a root cause', () => {
    const m = (key: string, rootCause: string | undefined, text: number, score: number): SimilarCase => ({ key, summary: '', score, matchPercent: Math.round(score * 100), signals: { part: 1, text, supplier: 0, rootCause: 0 }, reasons: [], resolved: true, ...(rootCause ? { rootCause } : {}) });
    expect(rootCauseHypotheses([m('A', 'worn tool', 0.5, 0.5), m('B', undefined, 0.9, 0.9), m('C', 'casting flash', 0.03, 0.66), m('D', 'operator', 0, 0.8)])).toEqual([
      { category: 'Machine', cause: 'worn tool', fromKey: 'A', matchPercent: 50 },
      { category: 'Man', cause: 'operator', fromKey: 'D', matchPercent: 80 },
    ]);
    expect(isRelevant(m('E', 'x', RELEVANT_TEXT, 0))).toBe(true);
    expect(isRelevant(m('F', 'x', 0, RELEVANT_SCORE - 0.01))).toBe(false);
  });
});

describe('fishbone on the sample plant', () => {
  it('places every sample root cause in the expected 6M category', async () => {
    const { SAMPLE_CASES } = await import('../src/core');
    const expected: Record<string, string> = {
      R01: 'Machine', R02: 'Machine', R03: 'Material', R04: 'Material', R05: 'Machine', R06: 'Method', R07: 'Machine', R08: 'Machine',
      R09: 'Machine', R10: 'Material', R11: 'Method', R12: 'Method', R13: 'Method', R14: 'Material', R15: 'Machine', R16: 'Method',
      R17: 'Machine', R18: 'Method', R19: 'Method', R20: 'Machine', R21: 'Method', R22: 'Machine', R23: 'Measurement', R24: 'Method',
      R25: 'Material', R26: 'Machine', R27: 'Machine', R28: 'Machine', R29: 'Material', R30: 'Material', R31: 'Measurement', R32: 'Machine',
      R33: 'Material', R34: 'Method', R35: 'Material', R36: 'Machine', R37: 'Environment', R38: 'Machine', R39: 'Method', R40: 'Machine',
    };
    const got = Object.fromEntries(SAMPLE_CASES.filter((c) => c.rootCause).map((c) => [c.id, classifyRootCause(c.rootCause!)]));
    expect(got).toEqual(expected);
  });
});
