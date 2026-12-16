import { describe, expect, it } from 'vitest';
import { adfToText, inferPartFamily, parseSeverity, parseStructuredFields, partNumber, renderStructuredFields, textToAdf, toNonconformance } from '../src/core';

describe('structured description parsing', () => {
  it('reads labelled lines case-insensitively, with bullets and bold, first value wins', () => {
    const f = parseStructuredFields('Intro line\n- **Part**: H-220 Housing\nsupplier LOT : L-1\n* Severity: major\nPart: other\nNot a field: x\nRoot cause: Worn bar: confirmed');
    expect(f).toEqual({ part: 'H-220 Housing', supplierLot: 'L-1', severity: 'major', rootCause: 'Worn bar: confirmed' });
  });

  it('maps severities', () => {
    expect(parseSeverity('Critical!')).toBe('Critical');
    expect(parseSeverity(' MAJOR')).toBe('Major');
    expect(parseSeverity('minor')).toBe('Minor');
    expect(parseSeverity('high')).toBeUndefined();
    expect(parseSeverity(undefined)).toBeUndefined();
  });

  it('infers part family and number', () => {
    expect(inferPartFamily('H-220 Housing')).toBe('Housing');
    expect(inferPartFamily('V-610 Valve body')).toBe('body');
    expect(inferPartFamily('X-1')).toBeUndefined();
    expect(inferPartFamily(undefined)).toBeUndefined();
    expect(partNumber('h-220 housing')).toBe('H-220');
    expect(partNumber('Widget')).toBe('WIDGET');
    expect(partNumber(undefined)).toBeUndefined();
  });

  it('builds a Nonconformance with optional fields only when present', () => {
    const nc = toNonconformance({
      key: 'Q-1', summary: 's', resolved: true, created: 'c', resolvedAt: 'r', status: 'Done', reporter: 'Ann',
      descriptionText: renderStructuredFields({ part: 'B-1 Bracket', partFamily: 'Brackets', line: 'L1', supplier: 'S', supplierLot: 'L', severity: 'Minor', quantity: '1', detectedAt: 'audit', defect: 'd', rootCause: 'rc', correctiveAction: 'ca' }).join('\n'),
    });
    expect(nc).toMatchObject({ partFamily: 'Brackets', line: 'L1', severity: 'Minor', quantity: '1', detectedAt: 'audit', resolvedAt: 'r', status: 'Done', reporter: 'Ann' });
    const bare = toNonconformance({ key: 'Q-2', summary: 's', descriptionText: '', resolved: false });
    expect(Object.keys(bare).sort()).toEqual(['description', 'key', 'resolved', 'summary']);
  });
});

describe('ADF helpers', () => {
  it('flattens ADF blocks, hard breaks and nested lists to lines', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Part: H-1' }, { type: 'hardBreak' }, { type: 'text', text: 'Line: 3' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Severity: Major' }] }] }] },
        { type: 'paragraph', content: [] },
      ],
    };
    expect(adfToText(doc)).toBe('Part: H-1\nLine: 3\nSeverity: Major');
    expect(adfToText({ type: 'text', text: 'tail' })).toBe('tail');
    expect(adfToText(null)).toBe('');
    expect(adfToText('plain')).toBe('plain');
  });

  it('round-trips text to ADF with headings', () => {
    const adf = textToAdf('## Title\nPart: H-1\n\nLine: 3');
    expect(adf.version).toBe(1);
    expect(adf.content?.[0]?.type).toBe('heading');
    expect(adfToText(adf)).toBe('Title\nPart: H-1\nLine: 3');
  });
});
