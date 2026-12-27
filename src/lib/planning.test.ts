import { describe, expect, it } from 'vitest';
import { draftPlan, eventLift, guessModel, isStockDay, masterRows, readMaster, skuBases, skuKey, stockLine, stockSummary, targetSheet, totalsOf, type PLine } from './planning';

const line = (date: string, units: number, o: Partial<PLine> = {}): PLine => ({ date, platform: 'Amazon.in', sku: 'A1', product: 'Jar', units, revenue: units * 100, adSpend: units * 10, adSales: units * 40, stock: null, ...o });
const month = (m: string, days: number, units: number, o: Partial<PLine> = {}) => Array.from({ length: days }, (_, i) => line(`${m}-${String(i + 1).padStart(2, '0')}`, units, o));

describe('skuBases', () => {
  it('uses only the days the platform has figures for', () => {
    // November whole (30 days, 2 a day), December only 20 days in (4 a day)
    const [b] = skuBases([...month('2026-11', 30, 2), ...month('2026-12', 20, 4)], ['2026-11', '2026-12']);
    expect(b.months.map((m) => [m.units, m.days])).toEqual([[60, 30], [80, 20]]);
    expect(b.perDay).toBeCloseTo(140 / 50);
    expect(b.asp).toBe(100);
    expect(b.adPerDay).toBeCloseTo(28);
  });
  it('a SKU with no sale on a day still counts that day, because the platform reported', () => {
    const lines = [...month('2026-12', 10, 5), ...month('2026-12', 2, 3, { sku: 'B2' })];
    const b2 = skuBases(lines, ['2026-11', '2026-12']).find((b) => b.sku === 'B2')!;
    expect(b2.months[1].days).toBe(10);
    expect(b2.perDay).toBeCloseTo(0.6);
  });
  it('takes the DRR from the latest 30 days and the newest stock figure', () => {
    const lines = [...month('2026-11', 30, 1), ...month('2026-12', 30, 3), line('2026-12-30', 0, { stock: 90 })];
    const [b] = skuBases(lines, ['2026-11', '2026-12']);
    expect(b.drrDays).toBe(30);
    expect(b.drr).toBeCloseTo(3);
    expect(b.stock).toBe(90);
  });
});

describe('draftPlan', () => {
  const bases = skuBases([...month('2026-11', 30, 2), ...month('2026-12', 30, 2)], ['2026-11', '2026-12']);
  it('is the daily rate times the days of the month', () => {
    expect(draftPlan(bases, '2027-01')).toEqual([{ platform: 'Amazon.in', sku: 'A1', product: 'Jar', units: 62, revenue: 6200, adSpend: 620 }]);
  });
  it('adds growth and events, and scales ads to the budget', () => {
    const lift = eventLift('2027-01', [{ name: 'Republic Day sale', from: '2027-01-20', days: 5, spikePct: 100 }]);
    expect(lift).toBeCloseTo(36 / 31);
    const [l] = draftPlan(bases, '2027-01', { growthPct: 10, lift, adBudget: 500 });
    expect(l.units).toBe(Math.round(2 * 31 * 1.1 * lift));
    expect(l.adSpend).toBe(500);
    expect(totalsOf([l]).units).toBe(l.units);
  });
});

describe('stockLine', () => {
  const base = (drr: number, stock: number | null) => ({ ...skuBases(month('2026-12', 30, drr, { stock: stock ?? undefined }), ['2026-11', '2026-12'])[0], stock });
  it('PO SKU: asks for the PO that brings stock to 30 days plus the 10 it takes to arrive', () => {
    const l = stockLine(base(10, 100), 'PO', 1, 0);
    expect([l.action, l.qty, Math.round(l.cover!), l.urgent]).toEqual(['RAISE_PO', 300, 10, false]);
  });
  it('FBA SKU: rounds up to the case pack and counts what is on the way', () => {
    const l = stockLine(base(10, 100), 'FBA', 24, 50);
    expect([l.action, l.qty]).toEqual(['SEND_FBA', 408]);   // 550 needed, 150 held or coming: 400, in packs of 24
  });
  it('says enough while stock and inbound cover the target days', () => {
    expect(stockLine(base(2, 100), 'FBA', 1, 0).action).toBe('ENOUGH');
    expect(stockLine(base(2, 40), 'PO', 1, 30).action).toBe('ENOUGH');
  });
  it('is urgent when stock runs out before a replenishment can land', () => {
    expect(stockLine(base(10, 50), 'FBA', 1, 0).urgent).toBe(true);
  });
  it('does not guess without a stock figure, sales or a type', () => {
    expect(stockLine(base(10, null), 'FBA', 1, 0).action).toBe('NO_STOCK_FIGURE');
    expect(stockLine(base(0, 10), 'FBA', 1, 0).action).toBe('NO_SALES');
    expect(stockLine(base(10, 10), 'UNSET', 1, 0).action).toBe('SET_TYPE');
    expect(stockSummary([stockLine(base(10, 100), 'PO', 1, 0), stockLine(base(10, 50), 'FBA', 1, 0)])).toMatchObject({ po: 1, poQty: 300, fba: 1, urgent: 1 });
  });
});

describe('SKU master', () => {
  it('guesses the type from the platform', () => {
    expect(['Amazon Vendor (1P)', 'Amazon (Cocoblu)', 'Blinkit', 'Amazon.in', 'Flipkart'].map(guessModel)).toEqual(['PO', 'PO', 'PO', 'FBA', 'UNSET']);
  });
  it('writes the sheet and reads the filled one back', () => {
    const bases = skuBases(month('2026-12', 5, 1), ['2026-11', '2026-12']);
    const rows = masterRows([{ slug: 'fulva', bases, setup: new Map([[skuKey('Amazon.in', 'A1'), { model: 'SELF' as const, casePack: 12 }]]) }]);
    expect(rows[1].slice(0, 6)).toEqual(['fulva', 'Amazon.in', 'A1', 'Jar', 'SELF', 12]);
    const back = readMaster([rows[0], ['fulva', 'Amazon.in', 'A1', 'Jar', 'po based', '6'], ['fulva', 'Flipkart', 'X', '', 'maybe', 1], ['', '', '']]);
    expect(back).toEqual({ rows: [{ brand: 'fulva', platform: 'Amazon.in', sku: 'A1', model: 'PO', casePack: 6 }], skipped: 1 });
  });
});

describe('isStockDay', () => {
  it('is Monday, Wednesday and Thursday in India', () => {
    // 28 Dec 2026 is a Monday
    expect(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].map((d) => isStockDay(new Date(`${d}T06:00:00Z`)))).toEqual([true, false, true, true, false]);
    expect(isStockDay(new Date('2026-12-27T20:00:00Z'))).toBe(true);   // already Monday in India
  });
});

describe('an approved plan as the target', () => {
  it('adds the SKU lines up by platform', () => {
    const sheet = targetSheet({ brand: 'fulva', month: '2027-01', lines: [
      { platform: 'Amazon.in', sku: 'A', product: 'A', units: 10, revenue: 1000, adSpend: 100 },
      { platform: 'Amazon.in', sku: 'B', product: 'B', units: 5, revenue: 700, adSpend: 0 },
      { platform: 'Flipkart', sku: 'A', product: 'A', units: 2, revenue: 200, adSpend: 20 },
    ] });
    expect(sheet.rows).toEqual([{ platform: 'Amazon.in', qty: 15, value: 1700, adSpend: 100, refQty: 0, refValue: 0 }, { platform: 'Flipkart', qty: 2, value: 200, adSpend: 20, refQty: 0, refValue: 0 }]);
    expect(sheet.url).toBe('/planning?brand=fulva');
  });
});
