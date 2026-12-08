import { describe, expect, it } from 'vitest';
import { adjustDelta, adjustSchema, docNumber, grnDeltas, grnSchema, outDeltas, shortfall } from './rules';

describe('WMS rules', () => {
  it('a GRN puts undamaged units in good stock and the rest in damaged', () => {
    expect(grnDeltas([{ skuId: 'a', received: 100, damaged: 4 }, { skuId: 'b', received: 0, damaged: 0 }])).toEqual([{ skuId: 'a', good: 96, damaged: 4 }]);
  });
  it('refuses a GRN with more damaged than received', () => {
    expect(grnSchema.safeParse({ date: '2026-12-08', lines: [{ skuId: 'a', received: 2, damaged: 3 }] }).success).toBe(false);
  });
  it('adds up the same SKU on two outward lines', () => {
    expect(outDeltas([{ skuId: 'a', qty: 3, from: 'GOOD' }, { skuId: 'a', qty: 2, from: 'GOOD' }, { skuId: 'a', qty: 1, from: 'DAMAGED' }])).toEqual([{ skuId: 'a', good: -5, damaged: -1 }]);
  });
  it('stops an outward that would take stock below zero', () => {
    const levels = new Map([['a', { good: 4, damaged: 1 }]]);
    expect(shortfall(levels, outDeltas([{ skuId: 'a', qty: 4, from: 'GOOD' }]))).toBeNull();
    expect(shortfall(levels, outDeltas([{ skuId: 'a', qty: 5, from: 'GOOD' }]))).toEqual({ skuId: 'a', kind: 'good', have: 4, need: 5 });
    expect(shortfall(levels, outDeltas([{ skuId: 'a', qty: 2, from: 'DAMAGED' }]))?.kind).toBe('damaged');
    expect(shortfall(levels, outDeltas([{ skuId: 'zz', qty: 1, from: 'GOOD' }]))?.have).toBe(0);
  });
  it('marking damage moves units from good to damaged', () => {
    expect(adjustDelta({ kind: 'DAMAGE', good: 3, damaged: 0 })).toEqual({ good: -3, damaged: 3 });
    expect(adjustDelta({ kind: 'ADJUST', good: -2, damaged: 1 })).toEqual({ good: -2, damaged: 1 });
  });
  it('a correction needs a reason, and opening stock cannot be negative', () => {
    const base = { clientId: 'c', skuId: 's', date: '2026-12-08' };
    expect(adjustSchema.safeParse({ ...base, kind: 'ADJUST', good: -1 }).success).toBe(false);
    expect(adjustSchema.safeParse({ ...base, kind: 'ADJUST', good: -1, note: 'recount' }).success).toBe(true);
    expect(adjustSchema.safeParse({ ...base, kind: 'OPENING', good: -1 }).success).toBe(false);
  });
  it('numbers documents within the month', () => {
    expect(docNumber('IN', new Date('2026-12-08T05:00:00Z'), 6)).toBe('IN-2612-0007');
  });
});
