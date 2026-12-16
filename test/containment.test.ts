import { describe, expect, it } from 'vitest';
import { CONTAINMENT_HOURS, classifyRootCause, containmentPlan, rootCauseHypotheses, type Nonconformance, type SimilarCase } from '../src/core';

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

  it('builds hypotheses only from matches with a root cause', () => {
    const m = (key: string, rootCause?: string): SimilarCase => ({ key, summary: '', score: 0.5, matchPercent: 50, signals: { part: 0, text: 0, supplier: 0, rootCause: 0 }, reasons: [], resolved: true, ...(rootCause ? { rootCause } : {}) });
    expect(rootCauseHypotheses([m('A', 'worn tool'), m('B')])).toEqual([{ category: 'Machine', cause: 'worn tool', fromKey: 'A', matchPercent: 50 }]);
  });
});
