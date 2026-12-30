import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { writeFileSync } from 'node:fs';
import type { AdsView, AmazonAccount, ProfitView, ReimburseView, SellerView, StockView, VendorView } from '@/lib/amazon/sp/view/data';
import { adsSummary, feedOf } from '@/lib/amazon/sp/view/ads';
import type { StoredRow } from '@/lib/amazon/aggregate';
import { profitOf } from '@/lib/amazon/sp/view/profit';
import { eachDay, rangeOf } from '@/lib/amazon/sp/view/shape';
import { reimburseOf, stockOf } from '@/lib/amazon/sp/view/stock';

vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: unknown; className?: string }) => h('a', { href, className }, children as never) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
const { Ads, Seller, Vendor } = await import('./Views');

const range = rangeOf('30', '2026-12-27');
const seller: AmazonAccount = { id: 'c1', kind: 'seller', country: 'IN', label: 'Amazon India · Seller', currency: 'INR', syncedAt: new Date('2026-12-27T13:10:00Z'), historyFrom: '2026-11-27', adIds: ['ad1'] };
const days = eachDay(range.from, range.to).map((date, i) => ({ date, units: 100 + (i * 7) % 40, revenue: 60000 + ((i * 7919) % 30000), orderItems: 95, sessions: 550 + i * 3, pageViews: 800 }));
const sv: SellerView = {
  kind: 'seller', range, now: { units: 3630, revenue: 2466831.2, orderItems: 3400, sessions: 17070, pageViews: 24720 }, before: { units: 3000, revenue: 2100000, orderItems: 2900, sessions: 18000, pageViews: 25000 },
  delta: { units: 21, revenue: 17.5, orderItems: 17.2, sessions: -5.2, pageViews: -1.1 }, conversion: 21.3, days, daysWithData: 21,
  products: [
    { asin: 'B0C1AAAAAA', name: 'Kerala Banana Chips, Coconut Oil Fried, 400g Family Pack', sku: 'CHIPS-400', units: 1200, revenue: 478800, sessions: 5200, pageViews: 7400, conversion: 23.1, buyBox: 98.4, price: 399, stock: 640, inbound: 300 },
    { asin: 'B0C2BBBBBB', name: null, sku: null, units: 14, revenue: 4186, sessions: 90, pageViews: 110, conversion: 15.6, buyBox: null, price: null, stock: null, inbound: null },
  ],
  orders: {
    count: 2764, cancelled: 61, pending: 12, units: 2931, value: 2119302.13, fba: 2300, business: 44, hours: Array.from({ length: 24 }, (_, i) => (i === 21 ? 300 : 50)),
    states: [{ name: 'KERALA', qty: 900, value: 610000 }, { name: 'KARNATAKA', qty: 400, value: 290000 }],
    rows: [
      { date: '2026-12-26', orderId: '402-1234567-1234567', sku: 'CHIPS-400', asin: 'B0C1AAAAAA', name: 'Kerala Banana Chips, Coconut Oil Fried, 400g Family Pack', qty: 2, amount: 798, status: 'Shipped - Delivered to Buyer', state: 'Shipped', channel: 'Amazon (FBA)', place: 'KOCHI, KERALA' },
      { date: '2026-12-26', orderId: '402-7654321-7654321', sku: 'MIX-200', asin: null, name: null, qty: 1, amount: 0, status: 'Cancelled', state: 'Cancelled', channel: 'Self-shipped', place: '' },
    ],
  },
  returns: { units: 123, rate: 4.2, reasons: [{ name: 'Unwanted item', qty: 60 }, { name: 'Defective', qty: 22 }], rows: [{ date: '2026-12-20', orderId: '402-1', sku: 'CHIPS-400', asin: 'B0C1AAAAAA', name: 'Kerala Banana Chips, Coconut Oil Fried, 400g Family Pack', qty: 1, reason: 'Unwanted item', channel: 'Amazon (FBA)', disposition: 'SELLABLE' }] },
  stockDay: '2026-12-27',
};
const vendor: AmazonAccount = { ...seller, id: 'v1', kind: 'vendor', label: 'Amazon India · Vendor' };
const vv: VendorView = {
  kind: 'vendor', range, now: { units: 318, revenue: 2615789.76, shippedUnits: 326, returnedUnits: 83, views: 94000 }, delta: { units: 12, revenue: 9.4, shippedUnits: null, views: -3 },
  days: eachDay(range.from, range.to).map((date, i) => ({ date, units: i < 27 ? 11 : 0, revenue: i < 27 ? 80000 + i * 900 : 0, shippedUnits: 10, returnedUnits: 2, views: 3000 })), lastDay: '2026-12-23',
  products: [{ asin: 'B0V1CCCCCC', units: 40, revenue: 320000, shippedUnits: 38, returnedUnits: 4, views: 9000, conversion: 0.4, stock: 55, openPo: 120 }], stockDay: '2026-12-23', stockUnits: 5400, openPoUnits: 2156,
};

const link = (o: { tab?: string }) => `/client/amazon?account=c1&range=30&tab=${o.tab ?? 'products'}`;
const file = (kind: string) => `/api/client/amazon/export?account=c1&range=30&kind=${kind}`;
const L = (txType: string, amountType: string, description: string, amount: number, sku: string | null, qty = 0) => ({ txType, amountType, description, amount, sku, qty });
const payLines = [
  L('Order', 'ItemPrice', 'Principal', 478800, 'CHIPS-400', 1200), L('Order', 'ItemPrice', 'Product Tax', 57456, 'CHIPS-400'), L('Order', 'ItemFees', 'Commission', -38304, 'CHIPS-400'), L('Order', 'ItemFees', 'Commission IGST', -6895, 'CHIPS-400'),
  L('Order', 'ItemFees', 'FBA Weight Handling Fee', -31200, 'CHIPS-400'), L('Refund', 'ItemPrice', 'Principal', -11970, 'CHIPS-400'), L('Order', 'ItemTCS', 'TCS-IGST', -2394, 'CHIPS-400'),
  L('Order', 'ItemPrice', 'Principal', 41860, 'MIX-200', 140), L('Order', 'ItemFees', 'Commission', -3349, 'MIX-200'),
  L('ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount', -42000, null), L('FBAFees', 'FBA Inventory Storage Fee', 'Base fee', -3100, null), L('other-transaction', 'FBA Inventory Reimbursement', 'WAREHOUSE_DAMAGE', 798, 'CHIPS-400'),
];
const pv = (costs: [string, number][]): ProfitView => ({ ...profitOf(payLines, new Map(costs)), range, names: { 'CHIPS-400': { name: 'Kerala Banana Chips, Coconut Oil Fried, 400g Family Pack', asin: 'B0C1AAAAAA' }, 'MIX-200': { name: null, asin: null } }, payouts: { count: 4, newest: '2026-12-23' }, firstDay: '2026-09-30' });
let adsForTab: AdsView | null = null;
const name = 'Kerala Banana Chips, Coconut Oil Fried, 400g Family Pack';
const stockV: StockView = {
  ...stockOf(
    [{ sku: 'CHIPS-400', asin: 'B0C1AAAAAA', fulfillable: 640, unsellable: 12, reserved: 35, inbound: 300 }, { sku: 'MIX-200', asin: 'B0C2BBBBBB', fulfillable: 9, unsellable: 0, reserved: 0, inbound: 0 }, { sku: 'HALWA-1KG', asin: 'B0C4DDDDDD', fulfillable: 820, unsellable: 0, reserved: 0, inbound: 0 }],
    [{ sku: 'CHIPS-400', asin: 'B0C1AAAAAA', name, mfnQty: null, fba: true }, { sku: 'MIX-200', asin: 'B0C2BBBBBB', name: 'Kerala Mixture 200g', mfnQty: null, fba: true }, { sku: 'PICKLE-300', asin: 'B0C3CCCCCC', name: 'Mango Pickle 300g', mfnQty: null, fba: true }, { sku: 'HALWA-1KG', asin: 'B0C4DDDDDD', name: 'Kozhikodan Halwa 1kg', mfnQty: null, fba: true }, { sku: 'JACK-SELF', asin: 'B0C5EEEEEE', name: 'Jackfruit Chips 250g', mfnQty: 60, fba: false }],
    new Map([['B0C1AAAAAA', 1200], ['B0C2BBBBBB', 140], ['B0C3CCCCCC', 45], ['B0C4DDDDDD', 60], ['B0C5EEEEEE', 21]]), 21, new Map([['CHIPS-400', 180]]),
  ),
  range, stockDay: '2026-12-27', salesDays: 21, days: eachDay(range.from, range.to).map((date, i) => ({ date, units: 2100 - i * 21 })),
};
const rc = (date: string, reason: string, sku: string, amount: number, qtyCash: number, qtyStock = 0, caseId: string | null = null) => ({ date, reimbursementId: `77${date.slice(8)}`, caseId, orderId: null, reason, sku, asin: sku === 'CHIPS-400' ? 'B0C1AAAAAA' : null, amount, qtyCash, qtyStock, qty: qtyCash + qtyStock });
const backV = (o: Partial<ReimburseView> = {}): ReimburseView => ({
  ...reimburseOf(
    [{ sku: 'CHIPS-400', description: 'WAREHOUSE_DAMAGE', amount: 798 }, { sku: 'CHIPS-400', description: 'WAREHOUSE_LOST', amount: 2394 }, { sku: 'MIX-200', description: 'COMPENSATED_CLAWBACK', amount: -299 }],
    [rc('2026-12-18', 'Lost_Warehouse', 'CHIPS-400', 2394, 6), rc('2026-12-09', 'Damaged_Warehouse', 'CHIPS-400', 798, 2, 0, '15012345671'), rc('2026-12-03', 'CustomerReturn', 'MIX-200', 0, 0, 1)],
    [{ month: '2026-11', sku: 'CHIPS-400', asin: 'B0C1AAAAAA', lost: 5, found: 2, damaged: 1, disposed: 0 }, { month: '2026-12', sku: 'CHIPS-400', asin: 'B0C1AAAAAA', lost: 9, found: 0, damaged: 3, disposed: 0 }, { month: '2026-12', sku: 'MIX-200', asin: null, lost: 1, found: 1, damaged: 0, disposed: 0 }],
    undefined, new Map([['15012345671', { subject: 'Damaged units not reimbursed', by: 'Waseem' }]]),
  ),
  range, names: { 'CHIPS-400': name, 'MIX-200': null }, months: ['2026-11', '2026-12'], ledgerMonths: ['2026-11', '2026-12'], listed: true, ...o,
});
const draw = (tab: 'products' | 'orders' | 'returns' | 'stock' | 'profit' | 'reimbursements' | 'ads', costs: [string, number][] = [['CHIPS-400', 180]]) => renderToStaticMarkup(h(Seller, { v: sv, a: seller, tab, link, file, profit: tab === 'profit' ? pv(costs) : null, ads: tab === 'ads' ? adsForTab : null, stock: tab === 'stock' ? stockV : null, back: tab === 'reimbursements' ? backV() : null }));

describe('the client Amazon page', () => {
  it('shows a seller the totals, the chart and the product table, with a download for each', () => {
    const html = draw('products');
    expect(html).toContain('₹24,66,831');
    expect(html).toContain('▲ 17.5%');
    expect(html).toContain('▼ 5.2%');
    expect(html).toContain('Amazon has sent 21 of these 30 days so far');
    expect(html).toContain('Kerala Banana Chips');
    expect(html).toContain('300 on the way');
    expect(html).toContain('Not at Amazon');
    expect(html).toContain('kind=products');
    expect(html).toContain('kind=daily');
    expect((html.match(/<rect /g) ?? []).length).toBe(30);
  });

  it('shows orders and returns on their own tabs', () => {
    const orders = draw('orders');
    expect(orders).toContain('402-1234567-1234567');
    expect(orders).toContain('21:00 to 22:00');
    expect(orders).toContain('KERALA');
    expect(orders).toContain('kind=orders');
    expect(orders).not.toContain('Why customers returned');
    const returns = draw('returns');
    expect(returns).toContain('Why customers returned');
    expect(returns).toContain('123 units returned, 4.2% of units ordered');
    expect(returns).toContain('kind=returns');
  });

  it('shows what is left after Amazon, and a profit only when every unit sold has a cost', () => {
    const part = draw('profit');
    expect(part).toContain('Where the money went');
    expect(part).toContain('₹5,20,660'); // product sales
    expect(part).toContain('Advertising');
    expect(part).toContain('140 units have no cost yet');
    expect(part).toContain('add the missing costs below');
    expect(part).toContain('Needs cost');
    expect(part).toContain('kind=profit-products');
    const whole = draw('profit', [['CHIPS-400', 180], ['MIX-200', 150]]);
    expect(whole).toContain('every unit has a cost');
    expect(whole).not.toContain('Needs cost');
    expect(whole).toMatch(/Profit<\/span><\/td><td[^>]*>₹1,47,640/); // 384,640 left after Amazon less 237,000 cost of goods
    // the only things to type or press are the cost boxes and their Save button
    expect((whole.match(/<input /g) ?? []).length).toBe(2);
    expect((whole.match(/<button/g) ?? []).length).toBe(1);
    expect(whole).toContain('nothing changes on Amazon');
  });

  const ad = (o: Partial<StoredRow>): StoredRow => ({ date: '2026-12-10', period: 'D', adType: 'SP', level: 'CAMPAIGN', campaignId: 'c1', campaignName: 'Banana chips | Exact', adGroupId: null, adGroupName: null, targetId: null, keywordText: null, matchType: null, targeting: null, searchTerm: null, placement: null, impressions: 0, clicks: 0, cost: 0, sales: 0, orders: 0, units: 0, ...o });
  const adRows = [...Array(30)].flatMap((_, i) => { const date = new Date(Date.UTC(2026, 10, 27 + i)).toISOString().slice(0, 10); return [ad({ date, impressions: 9000 + i * 150, clicks: 210 + i * 3, cost: 1900 + i * 40, sales: 9200 + i * 310, orders: 21 + (i % 5), units: 24 }), ad({ date, adType: 'SB', campaignId: 'c2', campaignName: 'Brand video | Kerala snacks', impressions: 14000, clicks: 60, cost: 520, sales: 1100, orders: 2, units: 2 })]; });
  const adsOf = (o: Partial<AdsView> = {}): AdsView => ({
    ...adsSummary(adRows, adRows.slice(0, 40), [{ term: 'kerala banana chips', impressions: 22000, clicks: 900, cost: 7400, sales: 61000, orders: 150, units: 160 }, { term: 'nendran chips 400g', impressions: 8000, clicks: 300, cost: 2600, sales: 19000, orders: 44, units: 45 }], range),
    linked: true, range, syncedAt: new Date('2026-12-27T03:00:00Z'), historyFrom: '2026-09-17',
    feed: feedOf([{ date: '2026-12-22', title: 'Fixed 12 listings that Amazon had suppressed', team: 'OPERATIONS', doneByName: 'Keerthi' }, { date: '2026-12-19', title: 'New A+ page for the 400g family pack', team: 'CREATIVE', doneByName: 'Sneha' }],
      [{ day: '2026-12-22', type: 'negative', items: [{ result: { ok: true } }, { result: { ok: true } }, { result: { ok: true } }], who: 'Arun' }, { day: '2026-12-15', type: 'bid', items: [...Array(14)].map(() => ({ result: { ok: true } })), who: 'Arun' }], range.from, '2026-12-27'),
    ...o,
  });
  adsForTab = adsOf();
  const drawAds = (o: Partial<AdsView> = {}, allSales?: number) => renderToStaticMarkup(h(Ads, { v: adsOf(o), a: seller, file, daily: '/client/daily', allSales }));

  it('shows the ads and what the team did, with nothing to press', () => {
    const html = drawAds({}, 520000);
    expect(html).toContain('Ad spend');
    expect(html).toContain('Sponsored Brands');
    expect(html).toContain('Banana chips | Exact');
    expect(html).toContain('kerala banana chips');
    expect(html).toMatch(/Ad spend was \d+\.\d% of all your sales/);
    expect(html).toContain('Stopped paying for 3 search terms that spent without selling');
    expect(html).toContain('Adjusted 14 bids to spend where it sells');
    expect(html).toContain('Fixed 12 listings that Amazon had suppressed');
    expect(html).toContain('4 things done');
    for (const k of ['ads-daily', 'ads-campaigns', 'ads-terms', 'team-work']) expect(html).toContain(`kind=${k}`);
    expect(html).not.toMatch(/<button|<form|<input|<select/);
    expect(draw('ads')).toContain('Ad spend by day'); // the Ads tab of a seller account
  });

  it('says so when no ads account is linked, and still shows the team feed', () => {
    const none = drawAds({ ...adsSummary([], [], [], range), linked: false });
    expect(none).toContain('is not linked to Backbone yet');
    expect(none).not.toContain('Ad spend by day');
    expect(none).toContain('What your Backbone team did');
    expect(drawAds({ feed: [] })).toContain('Your team&#x27;s work will appear here');
  });

  it('shows the stock that needs attention first, with the days it will last', () => {
    const html = draw('stock');
    expect(html).toContain('Ready to sell at Amazon');
    expect(html).toContain('1,469'); // 640 + 9 + 820 held by Amazon; the self-shipped 60 is not in it
    expect(html).toContain('Stock as Amazon counted it on 27 Dec');
    expect(html).toContain('Out of stock');
    expect(html).toContain('Running low');
    expect(html).toContain('Over 90 days of stock');
    expect(html).toContain('You ship this yourself');
    expect(html.indexOf('Mango Pickle 300g')).toBeLessThan(html.indexOf('Kerala Mixture 200g')); // out of stock before running low
    expect(html.indexOf('Kerala Mixture 200g')).toBeLessThan(html.indexOf('Kozhikodan Halwa 1kg'));
    expect(html).toContain('kind=stock');
  });

  it('shows what Amazon paid back and the lost or damaged units still open', () => {
    const html = draw('reimbursements');
    expect(html).toContain('₹2,893'); // 798 + 2,394 - 299 in the payouts
    expect(html).toContain('₹3,192'); // approved by Amazon in these days
    expect(html).toContain('Lost in Amazon&#x27;s warehouse');
    expect(html).toContain('Reimbursement taken back by Amazon');
    expect(html).toContain('for November and December');
    expect(html).toContain('Amazon case 15012345671');
    expect(html).toContain('1 as stock');
    expect(html).toContain('Won back by Backbone');
    expect((html.match(/Won by Backbone/g) ?? []).length).toBe(1); // only the reimbursement that carries a case number
    expect(html).toContain('Damaged units not reimbursed, raised by Waseem');
    expect(html).toContain('1 reimbursement, 2 units, on claims raised with Amazon');
    expect(html).toMatch(/Not yet found or paid for<\/p><p[^>]*>8</); // 12 lost net of found + 4 damaged = 16, less the 8 paid for
    for (const k of ['reimbursements', 'lost-stock']) expect(html).toContain(`kind=${k}`);
    const none = renderToStaticMarkup(h(Seller, { v: sv, a: seller, tab: 'reimbursements', link, file, back: backV({ ...reimburseOf([], [], []), ledgerMonths: [], listed: false }) }));
    expect(none).toContain('once Amazon has sent its first reimbursements list');
    const part = renderToStaticMarkup(h(Seller, { v: sv, a: seller, tab: 'reimbursements', link, file, back: backV({ ...reimburseOf([{ sku: null, description: 'WAREHOUSE_LOST', amount: 500 }], [], []), ledgerMonths: [], listed: false }) }));
    expect(part).toContain('Not read yet'); // money from the payout statements shows before the two new reports arrive
    expect(part).toContain('₹500');
  });

  it('has nothing a client could press to change anything on Amazon', () => {
    for (const tab of ['products', 'orders', 'returns', 'stock', 'reimbursements'] as const) expect(draw(tab)).not.toMatch(/<button|<form|<input|<select/);
    expect(renderToStaticMarkup(h(Vendor, { v: vv, a: vendor, file }))).not.toMatch(/<button|<form|<input|<select/);
  });

  it('shows a vendor what customers ordered, what shipped and the stock at Amazon', () => {
    const html = renderToStaticMarkup(h(Vendor, { v: vv, a: vendor, file }));
    expect(html).toContain('Ordered revenue');
    expect(html).toContain('the newest day here is 23 Dec');
    expect(html).toContain('2,156 more on open POs');
    expect(html).toContain('https://www.amazon.in/dp/B0V1CCCCCC');
    if (process.env.AMAZON_VIEW_DUMP) {
      const page = (body: string) => `<!doctype html><meta charset="utf-8"><script src="https://cdn.tailwindcss.com"></script><body class="bg-zinc-100 text-gray-900"><main class="mx-auto max-w-5xl px-4 py-8">${body}</main>`;
      for (const tab of ['products', 'orders', 'returns', 'stock', 'profit', 'reimbursements', 'ads'] as const) writeFileSync(`${process.env.AMAZON_VIEW_DUMP}/seller-${tab}.html`, page(draw(tab)));
      writeFileSync(`${process.env.AMAZON_VIEW_DUMP}/vendor.html`, page(html));
    }
  });
});
