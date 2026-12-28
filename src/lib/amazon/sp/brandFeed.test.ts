import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { SKU_HEAD, VENDOR_PORTAL, daysOfFiles, overlayRows, portalOf, recordsOf, sellerLines, toTab, type SpFeed } from './brandFeed';
import { mergeLines } from '@/lib/commandCentre';
import { mergeTabs } from '@/lib/marketDashboard';

const kwick = (date: string, portal: string, sku: string, revenue: number, units: number, adSpend = 0, adSales = 0, profit: number | '' = '') =>
  ({ date, portal, sku, revenue, units, orders: units, ad_spend: adSpend, ad_sales: adSales, net_profit: profit });
const feed = (lines: SpFeed['lines'], over: Partial<SpFeed> = {}): SpFeed => ({ slug: 'fregor', portal: 'Amazon.in', from: '2026-12-20', to: '2026-12-22', lines, ...over });

describe('portal names', () => {
  it('match the names the daily files use', () => {
    expect(portalOf('seller', 'IN')).toBe('Amazon.in');
    expect(portalOf('seller', 'US')).toBe('Amazon.com');
    expect(portalOf('vendor', 'IN')).toBe(VENDOR_PORTAL);
    expect(portalOf('seller', 'XX')).toBeNull();
  });
});

describe('seller lines from orders', () => {
  it('adds up a day and SKU, counts each order once, and prices a pending line at the listed price', () => {
    const lines = sellerLines([
      { date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 199 },
      { date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 2, price: 398 },
      { date: '2026-12-20', sku: 'A', orderId: 'o2', qty: 1, price: 0 },
      { date: '2026-12-20', sku: 'B', orderId: 'o2', qty: 0, price: 0 },
    ], new Map([['A', 210]]));
    expect(lines).toEqual([{ date: '2026-12-20', sku: 'A', revenue: 807, units: 4, orders: 2 }]);
  });
});

describe('laying Desk over the Kwick lines', () => {
  it('takes sales from Desk and keeps the ads and profit of the same line', () => {
    const rows = overlayRows([kwick('2026-12-20', 'Amazon.in', 'A', 500, 2, 40, 300, 120)], [feed([{ date: '2026-12-20', sku: 'A', revenue: 597, units: 3, orders: 3 }])]);
    expect(rows).toEqual([{ date: '2026-12-20', portal: 'Amazon.in', sku: 'A', revenue: 597, units: 3, orders: 3, ad_spend: 40, ad_sales: 300, net_profit: 120 }]);
  });

  it('a Kwick line Desk has no sale for shows no sale but keeps its ad spend, so nothing is counted twice', () => {
    const rows = overlayRows(
      [kwick('2026-12-20', 'Amazon.in', 'OLD-SKU', 500, 2, 40, 300), kwick('2026-12-20', 'Amazon.in', 'ADS-NOT-LINKED', 0, 0, 15, 0)],
      [feed([{ date: '2026-12-20', sku: 'NEW-SKU', revenue: 500, units: 2, orders: 2 }])],
    );
    expect(rows.reduce((t, r) => t + (r.revenue as number), 0)).toBe(500);
    expect(rows.reduce((t, r) => t + (r.ad_spend as number), 0)).toBe(55);
    expect(rows.find((r) => r.sku === 'NEW-SKU')).toMatchObject({ ad_spend: 0, ad_sales: 0, net_profit: '' });
  });

  it('leaves alone the days and portals Desk does not cover', () => {
    const rows = overlayRows(
      [kwick('2026-12-19', 'Amazon.in', 'A', 100, 1), kwick('2026-12-20', 'Flipkart', 'A', 100, 1), kwick('2026-12-20', VENDOR_PORTAL, 'B0X', 900, 3)],
      [feed([])],
    );
    expect(rows).toEqual([]);
  });

  it('a Vendor account speaks only for the days it has data for', () => {
    const f = feed([{ date: '2026-12-20', sku: 'B0X', revenue: 950, units: 3, orders: '' }], { portal: VENDOR_PORTAL, days: new Set(['2026-12-20']) });
    const rows = overlayRows([kwick('2026-12-20', VENDOR_PORTAL, 'B0X', 900, 3, 20, 200), kwick('2026-12-21', VENDOR_PORTAL, 'B0X', 800, 2)], [f]);
    expect(rows).toEqual([{ date: '2026-12-20', portal: VENDOR_PORTAL, sku: 'B0X', revenue: 950, units: 3, orders: '', ad_spend: 20, ad_sales: 200, net_profit: '' }]);
  });

  it('the later Kwick line for the same thing is the one whose ads are kept', () => {
    const rows = overlayRows([kwick('2026-12-20', 'Amazon.in', 'A', 1, 1, 10), kwick('2026-12-20', 'Amazon.in', 'A', 1, 1, 25)], [feed([{ date: '2026-12-20', sku: 'A', revenue: 9, units: 1, orders: 1 }])]);
    expect(rows).toHaveLength(1);
    expect(rows[0].ad_spend).toBe(25);
  });
});

describe('inside the brand pages', () => {
  const file = { DB_SkuDaily: [SKU_HEAD, ['2026-12-20', 'Amazon.in', 'A', 500, 2, 2, 40, 300, 120], ['2026-12-20', 'Amazon.in', 'GONE', 100, 1, 1, 5, 0, 10], ['2026-12-19', 'Amazon.in', 'A', 250, 1, 1, 20, 100, 60]] };
  const feeds = [feed([{ date: '2026-12-20', sku: 'A', revenue: 597, units: 3, orders: 3 }])];

  it('the brand list reads Desk for covered days and the file for the rest', () => {
    const tab = toTab(SKU_HEAD, overlayRows(recordsOf([file]).rows, feeds))!;
    const lines = mergeLines([
      { brand: 'fregor', kind: 'sales', runDate: '2026-12-21', tabs: file, stamp: '2026-12-21T04:00:00Z' },
      { brand: 'fregor', kind: 'sales', runDate: '2026-12-21', tabs: { DB_SkuDaily: tab }, stamp: '9999-12-31T00:00:00.000Z' },
    ]);
    const on = (d: string) => lines.filter((l) => l.date === d);
    expect(on('2026-12-20').reduce((t, l) => t + l.revenue, 0)).toBe(597);
    expect(on('2026-12-20').reduce((t, l) => t + l.adSpend, 0)).toBe(45);
    expect(on('2026-12-19')).toMatchObject([{ revenue: 250, adSpend: 20, profit: 60 }]);
  });

  it('the full dashboard page keeps the layout of its files and its older days', () => {
    const base = { DB_SkuDaily: [SKU_HEAD, ['2026-12-10', 'Amazon.in', 'A', 300, 1, 1, 30, 150, 70]] };
    const { head, rows } = recordsOf([file]);
    const wide = [feed([{ date: '2026-12-10', sku: 'A', revenue: 1, units: 1, orders: 1 }, { date: '2026-12-20', sku: 'A', revenue: 597, units: 3, orders: 3 }, { date: '2026-12-22', sku: 'A', revenue: 199, units: 1, orders: 1 }], { from: '2026-12-01' })];
    const tab = toTab(head!, overlayRows(rows, daysOfFiles(wide, rows)))!;
    const merged = mergeTabs(base, [file, { DB_SkuDaily: tab }]).DB_SkuDaily;
    const sum = (d: string, col: number) => merged.slice(1).filter((r) => r[0] === d).reduce((t, r) => t + (r[col] as number), 0);
    expect(sum('2026-12-10', 3)).toBe(300);          // a day older than the files: the page's own figure, ads kept
    expect(sum('2026-12-10', 6)).toBe(30);
    expect(sum('2026-12-20', 3)).toBe(597);
    expect(sum('2026-12-20', 6)).toBe(45);
    expect(sum('2026-12-19', 3)).toBe(0);            // the files hold this day and Desk had no order on it
    expect(sum('2026-12-19', 6)).toBe(20);
    expect(sum('2026-12-22', 3)).toBe(199);          // a day after the files' last one
  });

  it('a file with no sales columns gets nothing laid over it', () => {
    expect(toTab(['date', 'note'], [{ date: '2026-12-20' }])).toBeNull();
  });
});
