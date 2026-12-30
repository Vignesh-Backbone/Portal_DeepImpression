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

// ── Desk's own profit (30 Dec 2026), so the Kwick product call can stop ───────────────────────────────────────────────
import { PNL_HEAD, beforeAds, feeRates, fullFrom, ownLines, pnlTab, refundsOf, taxShares } from './brandFeed';

const pay = (sku: string | null, txType: string, amountType: string, description: string, amount: number, qty = 0) => ({ sku, txType, amountType, description, amount, qty });

describe('what Amazon charges, learnt from the payouts', () => {
  const rates = feeRates([
    pay('A', 'Order', 'ItemPrice', 'Principal', 1000, 10), pay('A', 'Order', 'ItemPrice', 'Product Tax', 180),
    pay('A', 'Order', 'ItemFees', 'Commission', -100), pay('A', 'Order', 'ItemFees', 'Commission IGST', -18), pay('A', 'Order', 'ItemFees', 'FBA Pick & Pack Fee', -82),
    pay('B', 'Order', 'ItemPrice', 'Principal', 1000, 5), pay('B', 'Order', 'ItemFees', 'Fixed closing fee', -100),
    pay(null, 'other-transaction', 'other-transaction', 'Amazon Easy Ship Charges', -60),
    pay(null, 'ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount', -500),
    pay('A', 'Order', 'ItemTCS', 'TCS-IGST', -5),
  ]);
  it('gives a fee per unit for each SKU, with the GST on the fee', () => {
    expect(rates.perUnit.get('A')).toBe(20);
    expect(rates.perUnit.get('B')).toBe(20);
  });
  it('keeps a share of sales for a SKU it has not seen and for charges with no product, and leaves ads and tax out', () => {
    expect(rates.share).toBeCloseTo(0.15);
    expect(rates.shared).toBeCloseTo(0.03);
  });
  it('says nothing when no payout has been read yet', () => {
    expect(feeRates([])).toEqual({ perUnit: new Map(), share: 0, shared: 0 });
  });
});

describe('refunds in the payouts', () => {
  it('adds up a day and SKU: the money with its tax, the tax, and one for each refunded line', () => {
    const lines = [
      { date: '2026-12-21', ...pay('A', 'Refund', 'ItemPrice', 'Principal', -168.64) }, { date: '2026-12-21', ...pay('A', 'Refund', 'ItemPrice', 'Product Tax', -30.36) },
      { date: '2026-12-21', ...pay('A', 'Refund', 'ItemFees', 'Fixed closing fee', 5) }, { date: '2026-12-21', ...pay('A', 'Order', 'ItemPrice', 'Principal', 168.64, 1) },
    ];
    expect(refundsOf(lines)).toEqual([{ date: '2026-12-21', sku: 'A', amount: 199, tax: 30.36, count: 1 }]);
  });
});

describe('a seller account with its own profit', () => {
  const rates = { perUnit: new Map([['A', 20]]), share: 0.15, shared: 0.03 };
  const lines = ownLines([
    { date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 2, price: 236, tax: 36, promo: 10 },
    { date: '2026-12-20', sku: 'NEW', orderId: 'o2', qty: 1, price: 118, tax: 18 },
  ], new Map(), rates, new Map([['A', 30]]), [{ date: '2026-12-21', sku: 'A', amount: 118, tax: 18, count: 1 }], true);
  const f = feed(lines, { profit: true, known: new Set(['A', 'NEW']), alias: new Map([['B0A', 'A']]) });

  it('puts tax, fees, promotions and cost on each line', () => {
    expect(lines[0]).toMatchObject({ sku: 'A', revenue: 236, units: 2, own: { tax: 36, promo: 10, fees: 46, cost: 60 } });   // 2 × 20, and 3% of 200 for the shared charges
    expect(lines[1].own).toMatchObject({ tax: 18, fees: 18, cost: 0 });   // 15% + 3% of 100; no cost entered counts none
    expect(beforeAds(236, lines[0].own!)).toBe(84);
  });

  it('prices a pending order at the listed price and takes the usual tax share off it', () => {
    const [l] = ownLines([{ date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 118, tax: 18 }, { date: '2026-12-20', sku: 'A', orderId: 'o2', qty: 1, price: 0 }], new Map([['A', 118]]), { perUnit: new Map(), share: 0, shared: 0 }, new Map(), [], true);
    expect(l).toMatchObject({ revenue: 236, own: { tax: 36 } });
  });

  it('takes no tax off in the US store, where prices are shown without it', () => {
    const [l] = ownLines([{ date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 100, tax: 7 }], new Map(), { perUnit: new Map(), share: 0.1, shared: 0 }, new Map(), [], false);
    expect(l.own).toMatchObject({ tax: 0, fees: 10 });
  });

  it('works the net profit out itself: the file\'s figure is replaced and ads are taken off', () => {
    const rows = overlayRows([kwick('2026-12-20', 'Amazon.in', 'A', 500, 2, 40, 300, 999), kwick('2026-12-20', 'Amazon.in', 'ADS-NOT-LINKED', 0, 0, 15, 0)], [f]);
    expect(rows.find((r) => r.sku === 'A')).toMatchObject({ revenue: 236, units: 2, ad_spend: 40, ad_sales: 300, net_profit: 44 });
    expect(rows.find((r) => r.sku === 'ADS-NOT-LINKED')).toMatchObject({ ad_spend: 15, net_profit: -15 });
    expect(rows.find((r) => r.sku === 'NEW')).toMatchObject({ net_profit: 82 });
  });

  it('a refund paid on a day with no sale of that product is a line of its own', () => {
    const rows = overlayRows([], [f]);
    expect(rows.find((r) => r.date === '2026-12-21')).toMatchObject({ sku: 'A', revenue: 0, units: 0, net_profit: -100 });
  });

  it('an ads line of the files named by ASIN joins the line of its SKU; one it cannot place stays as it is', () => {
    const rows = overlayRows([kwick('2026-12-20', 'Amazon.in', 'B0A', 0, 0, 25, 118), kwick('2026-12-20', 'Amazon.in', 'B0UNKNOWN', 0, 0, 5, 0)], [f]);
    expect(rows.find((r) => r.sku === 'A')).toMatchObject({ revenue: 236, ad_spend: 25, ad_sales: 118, net_profit: 59 });
    expect(rows.some((r) => r.sku === 'B0A')).toBe(false);
    expect(rows.find((r) => r.sku === 'B0UNKNOWN')).toMatchObject({ ad_spend: 5, net_profit: -5 });
    expect(rows.reduce((t, r) => t + (r.ad_spend as number), 0)).toBe(30);
  });

  it('makes the daily profit rows in the files\' own layout, and they lay over the page like a file\'s', () => {
    const rows = overlayRows([kwick('2026-12-20', 'Amazon.in', 'A', 500, 2, 40, 300, 999)], [f]), pnl = pnlTab(rows, [f])!;
    expect(pnl[0]).toEqual(PNL_HEAD);
    expect(pnl[1]).toEqual(['2026-12-20', 354, 0, 354, 64, 10, 40, 60, 126, 3]);
    expect(pnl[2]).toEqual(['2026-12-21', 0, 118, -118, 0, 0, 0, 0, -100, -1]);
    const page = { DB_PnL_Daily: [PNL_HEAD, ['2026-12-19', 1, 0, 1, 0, 0, 0, 0, 1, 1], ['2026-12-20', 500, 0, 500, 0, 0, 40, 0, 999, 2]] };
    const merged = mergeTabs(page, [{ DB_PnL_Daily: pnl as unknown[][] }]).DB_PnL_Daily;
    expect(merged.map((r) => r[0])).toEqual(['date', '2026-12-19', '2026-12-20', '2026-12-21']);
    expect(merged[2][8]).toBe(126);
    expect(toTab(SKU_HEAD, rows)![1]).toHaveLength(SKU_HEAD.length);   // what Desk keeps for its sums does not reach the page
  });

  it('says nothing about profit for a brand read only through a Vendor account', () => {
    const v = feed([{ date: '2026-12-20', sku: 'B0X', revenue: 950, units: 3, orders: '' }], { portal: VENDOR_PORTAL, days: new Set(['2026-12-20']) });
    const rows = overlayRows([kwick('2026-12-20', VENDOR_PORTAL, 'B0X', 900, 3, 20, 200)], [v]);
    expect(rows[0]).toMatchObject({ net_profit: '' });
    expect(pnlTab(rows, [v])).toBeNull();
  });

  it('once the files carry ads only, a day with sales and no ads line is still Desk\'s to tell', () => {
    const seller = feed([{ date: '2026-12-20', sku: 'A', revenue: 100, units: 1, orders: 1 }, { date: '2026-12-21', sku: 'A', revenue: 100, units: 1, orders: 1 }, { date: '2026-12-22', sku: 'A', revenue: 100, units: 1, orders: 1 }], { from: '2026-12-01', to: '2026-12-22' });
    const files = [kwick('2026-12-20', 'Amazon.in', 'A', 0, 0, 10, 0), kwick('2026-12-22', 'Amazon.in', 'A', 0, 0, 10, 0)];
    const [days] = daysOfFiles([seller], files);
    expect([...days.days!].sort()).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  });
});

describe('fullFrom', () => {
  it('starts at the first pull, not at a stray older order', () => {
    expect(fullFrom('2026-03-11', '2026-11-27')).toBe('2026-11-27');
  });
  it('starts at the first order when the pull reaches further back', () => {
    expect(fullFrom('2026-12-05', '2026-11-27')).toBe('2026-12-05');
    expect(fullFrom('2026-12-05', null)).toBe('2026-12-05');
  });
  it('is nothing without an order', () => {
    expect(fullFrom(null, '2026-11-27')).toBeNull();
  });
});

describe('tax on orders whose line names none', () => {
  const none = { perUnit: new Map<string, number>(), share: 0, shared: 0 };
  const paid = [
    pay('A', 'Order', 'ItemPrice', 'Principal', 1000, 10), pay('A', 'Order', 'ItemPrice', 'Product Tax', 180),
    pay('B', 'Order', 'ItemPrice', 'Principal', 2000, 10), pay('B', 'Order', 'ItemPrice', 'Product Tax', 100),
    pay('A', 'Order', 'ItemPrice', 'Shipping', 50), pay('A', 'Order', 'ItemPrice', 'Shipping tax', 9),
    pay('A', 'Refund', 'ItemPrice', 'Product Tax', -18), pay('A', 'Order', 'ItemFees', 'Commission', -100),
  ];
  it('reads the tax share of each SKU and of the account from the payouts', () => {
    const t = taxShares(paid);
    expect(t.bySku.get('A')).toBeCloseTo(180 / 1180, 6);
    expect(t.bySku.get('B')).toBeCloseTo(100 / 2100, 6);
    expect(t.all).toBeCloseTo(280 / 3280, 6);
    expect(taxShares([]).all).toBeNull();
  });
  it("takes the SKU's payout share off an order Amazon ships, and keeps the tax a line names", () => {
    const [l] = ownLines([
      { date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 118, tax: 0 },
      { date: '2026-12-20', sku: 'A', orderId: 'o2', qty: 1, price: 118, tax: 18 },
    ], new Map(), none, new Map(), [], true, taxShares(paid));
    expect(l.own?.tax).toBeCloseTo(36, 2);
  });
  it("uses the account's share for a SKU the payouts do not name", () => {
    const [l] = ownLines([{ date: '2026-12-20', sku: 'NEW', orderId: 'o1', qty: 1, price: 328, tax: 0 }], new Map(), none, new Map(), [], true, taxShares(paid));
    expect(l.own?.tax).toBeCloseTo(28, 2);
  });
  it('uses the share of the orders that name their tax when there is no payout yet', () => {
    const lines = ownLines([
      { date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 118, tax: 18 },
      { date: '2026-12-20', sku: 'B', orderId: 'o2', qty: 1, price: 236, tax: 0 },
    ], new Map(), none, new Map(), [], true, taxShares([]));
    expect(lines.find((l) => l.sku === 'B')?.own?.tax).toBeCloseTo(36, 2);
  });
  it('takes none where prices carry no tax', () => {
    const [l] = ownLines([{ date: '2026-12-20', sku: 'A', orderId: 'o1', qty: 1, price: 118, tax: 0 }], new Map(), none, new Map(), [], false, taxShares(paid));
    expect(l.own?.tax).toBe(0);
  });
});
