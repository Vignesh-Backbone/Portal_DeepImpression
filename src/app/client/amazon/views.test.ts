import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { writeFileSync } from 'node:fs';
import type { AmazonAccount, ProfitView, SellerView, VendorView } from '@/lib/amazon/sp/view/data';
import { profitOf } from '@/lib/amazon/sp/view/profit';
import { eachDay, rangeOf } from '@/lib/amazon/sp/view/shape';

vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: unknown; className?: string }) => h('a', { href, className }, children as never) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
const { Seller, Vendor } = await import('./Views');

const range = rangeOf('30', '2026-12-27');
const seller: AmazonAccount = { id: 'c1', kind: 'seller', country: 'IN', label: 'Amazon India · Seller', currency: 'INR', syncedAt: new Date('2026-12-27T13:10:00Z'), historyFrom: '2026-11-27' };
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
const draw = (tab: 'products' | 'orders' | 'returns' | 'profit', costs: [string, number][] = [['CHIPS-400', 180]]) => renderToStaticMarkup(h(Seller, { v: sv, a: seller, tab, link, file, profit: tab === 'profit' ? pv(costs) : null }));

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

  it('has nothing a client could press to change anything on Amazon', () => {
    for (const tab of ['products', 'orders', 'returns'] as const) expect(draw(tab)).not.toMatch(/<button|<form|<input|<select/);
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
      for (const tab of ['products', 'orders', 'returns', 'profit'] as const) writeFileSync(`${process.env.AMAZON_VIEW_DUMP}/seller-${tab}.html`, page(draw(tab)));
      writeFileSync(`${process.env.AMAZON_VIEW_DUMP}/vendor.html`, page(html));
    }
  });
});
