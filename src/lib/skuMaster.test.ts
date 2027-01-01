import { describe, expect, it } from 'vitest';
import { inForce, kindOf, pnlLine, priceSheet, readPriceSheet, soldIn, totalOf, unitOf, type PriceRow } from './skuMaster';
import type { Line } from '@/lib/commandCentre';

const row = (o: Partial<PriceRow> = {}): PriceRow => ({ brand: 'fregor', platform: 'Amazon.in', sku: 'A', code: 'B0TEST', product: 'Perfume', mrp: 299, price: 236, gstPct: 18, feePct: 25, marginPct: null, cogs: 75, ...o });
const line = (o: Partial<Line>): Line => ({ date: '2027-01-05', platform: 'Amazon.in', sku: 'A', product: 'Perfume', revenue: 0, units: 0, orders: 0, adSpend: 0, adSales: 0, profit: null, stock: null, ...o });

describe('unitOf', () => {
  it('works a marketplace unit: tax on the price, fees as a share of it', () => {
    const u = unitOf(row());
    expect(u.tax).toBe(36); expect(u.platform).toBe(59); expect(u.net).toBe(141); expect(u.profit).toBe(66);
    expect(u.breakEven).toBeCloseTo(66 / 236, 6);
    expect(u.missing).toEqual([]);
  });
  it('works a PO based unit: the platform keeps its margin, tax is on what the brand bills', () => {
    const u = unitOf(row({ platform: 'Amazon Vendor (1P)', price: 200, feePct: null, marginPct: 41, gstPct: 18, cogs: 60 }));
    expect(kindOf('Amazon Vendor (1P)')).toBe('VENDOR');
    expect(u.platform).toBe(82); expect(u.tax).toBe(18); expect(u.net).toBe(100); expect(u.profit).toBe(40);
    expect(u.breakEven).toBeCloseTo(0.2, 6);
  });
  it('tells no profit until every figure is in, and says what is missing', () => {
    const u = unitOf(row({ cogs: null, gstPct: null }));
    expect(u.profit).toBeNull(); expect(u.breakEven).toBeNull();
    expect(u.missing).toEqual(['GST', 'COGS']);
    expect(unitOf(row({ price: null })).missing).toContain('selling price');
  });
  it('a loss per unit gives a break-even below zero: no ads can pay', () => {
    expect(unitOf(row({ cogs: 200 })).breakEven).toBeLessThan(0);
  });
});

describe('inForce', () => {
  const rows = [{ month: '2026-11', v: 1 }, { month: '2027-01', v: 2 }];
  it('takes the latest row that starts in or before the month', () => {
    expect(inForce(rows, '2026-12')?.v).toBe(1);
    expect(inForce(rows, '2027-01')?.v).toBe(2);
    expect(inForce(rows, '2027-03')?.v).toBe(2);
    expect(inForce(rows, '2026-10')).toBeNull();
  });
});

describe('the month P&L', () => {
  const lines = [line({ units: 2, revenue: 470, adSpend: 40, adSales: 236 }), line({ date: '2027-01-09', units: 8, revenue: 1880, adSpend: 160, adSales: 472 }), line({ date: '2026-12-30', units: 50, revenue: 9999 }), line({ sku: 'ADS-NOT-LINKED', adSpend: 100 })];
  it('adds up the month per SKU and leaves other months out', () => {
    const s = soldIn(lines, '2027-01');
    expect(s.find((x) => x.sku === 'A')).toMatchObject({ units: 10, adSpend: 200, adSales: 708 });
  });
  it('profit = units at the master figures, less ads; flags ads beyond break-even', () => {
    const [a, ads] = soldIn(lines, '2027-01').map((s) => pnlLine(s, s.sku === 'A' ? row() : null));
    expect(a.sales).toBe(2360); expect(a.beforeAds).toBe(660); expect(a.profit).toBe(460);
    expect(a.acos).toBeCloseTo(200 / 708, 6);
    expect(a.over).toBe(true); // 28.2% against a break-even of 28.0%
    expect(ads.profit).toBe(-100); // ads with no units: the spend is lost
    expect(totalOf([a, ads]).profit).toBe(360);
  });
  it('leaves the total open while a SKU with sales has no cost', () => {
    const [a] = soldIn(lines, '2027-01').map((s) => pnlLine(s, row({ cogs: null })));
    expect(a.profit).toBeNull();
    expect(totalOf([a])).toMatchObject({ profit: null, open: 1 });
  });
});

describe('the Excel file', () => {
  it('reads back what it wrote, and skips rows it cannot read', () => {
    const sheet = priceSheet([row(), row({ sku: 'B', platform: 'Flipkart', code: 'FSN1', feePct: null })]);
    const back = readPriceSheet([...sheet, ['', '', ''], ['fregor', '', 'X'], ['fregor', 'Amazon.in', 'C', '', '', '', 'abc']]);
    expect(back.rows).toHaveLength(2);
    expect(back.rows[0]).toEqual(row());
    expect(back.rows[1].feePct).toBeNull();
    expect(back.skipped).toBe(2);
  });
  it('reads figures typed with a sign or a comma', () => {
    const back = readPriceSheet([[], ['Fregor', 'Amazon.in', 'A', '', '', '', '₹1,299', '999', '18%', '25', '', '75.5']]);
    expect(back.rows[0]).toMatchObject({ brand: 'fregor', mrp: 1299, price: 999, gstPct: 18, feePct: 25, cogs: 75.5 });
  });
});
