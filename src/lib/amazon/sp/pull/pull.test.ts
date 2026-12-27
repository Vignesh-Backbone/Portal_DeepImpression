import { describe, it, expect, vi, beforeEach } from 'vitest';
import { gzipSync } from 'zlib';
import {
  fileShape, localDayHour, parseFbaReturns, parseFbaStock, parseListings, parseMfnReturns, parseOrders, parseSalesTraffic, parseSettlement, parseTsv,
  parseVendorInventory, parseVendorSales, parseVendorTraffic, toDay,
} from './parse';
import { planJobs, reportRequest, SP_SPEC_BY_KEY } from './specs';

const tsv = (...lines: string[][]) => lines.map((l) => l.join('\t')).join('\r\n');

describe('reading Amazon files', () => {
  it('finds columns by name whatever the capitals or spaces', () => {
    const rows = parseTsv('\uFEFF' + tsv(['Order ID', 'Merchant SKU', 'Return quantity'], ['1', 'A', '2'], ['']));
    expect(rows).toEqual([{ 'order-id': '1', 'merchant-sku': 'A', 'return-quantity': '2' }]);
  });

  it('reads the date styles Amazon uses', () => {
    expect(toDay('2026-12-20T05:13:22+00:00')).toBe('2026-12-20');
    expect(toDay('20.12.2026 05:13:22 UTC')).toBe('2026-12-20');
    expect(toDay('20/12/2026')).toBe('2026-12-20');
    expect(toDay('20-Dec-2026')).toBe('2026-12-20');
    expect(toDay('')).toBeNull();
  });

  it('puts an order on the store day and hour, not the UTC one', () => {
    expect(localDayHour(new Date('2026-12-20T19:45:00Z'), 'Asia/Kolkata')).toEqual({ date: '2026-12-21', hour: 1 });
    expect(localDayHour(new Date('2026-12-20T19:45:00Z'), 'Asia/Dubai')).toEqual({ date: '2026-12-20', hour: 23 });
  });

  it('keeps order lines without name, address or pin code', () => {
    const rows = parseOrders(parseTsv(tsv(
      ['amazon-order-id', 'purchase-date', 'order-status', 'fulfillment-channel', 'sales-channel', 'sku', 'asin', 'item-status', 'quantity', 'currency', 'item-price', 'item-tax', 'shipping-price', 'item-promotion-discount', 'ship-promotion-discount', 'ship-city', 'ship-state', 'ship-postal-code', 'is-business-order', 'recipient-name'],
      ['402-1', '2026-12-20T19:45:00+00:00', 'Shipped', 'Amazon', 'Amazon.in', 'SKU-1', 'B0AAA', 'Shipped', '2', 'INR', '1,198.00', '57.05', '40', '100', '40', 'Kochi', 'Kerala', '682001', 'false', 'Someone'],
      ['', '2026-12-20T19:45:00+00:00', 'Shipped', 'Amazon', 'Amazon.in', 'SKU-2', '', '', '1', 'INR', '10', '', '', '', '', '', '', '', '', ''],
    )), 'Asia/Kolkata');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId: '402-1', sku: 'SKU-1', date: '2026-12-21', hour: 1, qty: 2, price: 1198, tax: 57.05, shipping: 40, promo: 140, state: 'KERALA', city: 'KOCHI', b2b: false, channel: 'Amazon' });
    expect(JSON.stringify(rows[0])).not.toMatch(/682001|Someone/);
  });

  it('reads a day of sales and traffic: the total and each product with activity', () => {
    const rows = parseSalesTraffic({
      salesAndTrafficByDate: [{ date: '2026-12-20', salesByDate: { orderedProductSales: { amount: 5000.5, currencyCode: 'INR' }, unitsOrdered: 9, totalOrderItems: 8 }, trafficByDate: { sessions: 300, pageViews: 420, buyBoxPercentage: 91.2 } }],
      salesAndTrafficByAsin: [
        { parentAsin: 'B0P', childAsin: 'B0C1', sku: 'S1', salesByAsin: { unitsOrdered: 9, orderedProductSales: { amount: 5000.5, currencyCode: 'INR' }, totalOrderItems: 8 }, trafficByAsin: { sessions: 250, pageViews: 350, buyBoxPercentage: 95 } },
        { parentAsin: 'B0P', childAsin: 'B0C2', salesByAsin: { unitsOrdered: 0, orderedProductSales: { amount: 0 } }, trafficByAsin: { sessions: 0, pageViews: 0 } },
      ],
    }, '2026-12-20');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ asin: '*', units: 9, revenue: 5000.5, sessions: 300, buyBox: 91.2 });
    expect(rows[1]).toMatchObject({ asin: 'B0C1', parentAsin: 'B0P', sku: 'S1', units: 9, pageViews: 350 });
  });

  it('reads FBA stock and the catalogue, dropping products with nothing in stock', () => {
    const stock = parseFbaStock(parseTsv(tsv(
      ['sku', 'asin', 'afn-fulfillable-quantity', 'afn-unsellable-quantity', 'afn-reserved-quantity', 'afn-total-quantity', 'afn-inbound-working-quantity', 'afn-inbound-shipped-quantity', 'afn-inbound-receiving-quantity'],
      ['S1', 'B01', '40', '2', '3', '45', '0', '10', '5'], ['S2', 'B02', '0', '0', '0', '0', '0', '0', '0'],
    )), '2026-12-21');
    expect(stock).toEqual([{ kind: 'F', date: '2026-12-21', sku: 'S1', asin: 'B01', fulfillable: 40, unsellable: 2, reserved: 3, inbound: 15, total: 45 }]);
    expect(parseListings(parseTsv(tsv(['item-name', 'seller-sku', 'price', 'quantity', 'asin1', 'fulfillment-channel', 'status'], ['Kerala Banana Chips 200g', 'S1', '199', '', 'B01', 'AMAZON_IN', 'Active']))))
      .toEqual([{ sku: 'S1', asin: 'B01', name: 'Kerala Banana Chips 200g', price: 199, mfnQty: null, status: 'Active', channel: 'AMAZON_IN' }]);
  });

  it('reads both kinds of return and leaves the buyer comment out', () => {
    const fba = parseFbaReturns(parseTsv(tsv(['return-date', 'order-id', 'sku', 'asin', 'quantity', 'detailed-disposition', 'reason', 'status', 'customer-comments'], ['2026-12-19T10:00:00+00:00', '402-1', 'S1', 'B01', '1', 'SELLABLE', 'UNWANTED_ITEM', 'Unit returned to inventory', 'did not like it'])));
    expect(fba).toEqual([{ channel: 'FBA', date: '2026-12-19', orderId: '402-1', sku: 'S1', asin: 'B01', qty: 1, reason: 'UNWANTED_ITEM', disposition: 'SELLABLE', status: 'Unit returned to inventory' }]);
    const mfn = parseMfnReturns(parseTsv(tsv(['Order ID', 'Return request date', 'Return request status', 'ASIN', 'Merchant SKU', 'Return quantity', 'Return reason', 'Resolution'], ['402-2', '18-Dec-2026', 'Approved', 'B02', 'S2', '2', 'DEFECTIVE', 'StandardRefund'])));
    expect(mfn[0]).toMatchObject({ channel: 'MFN', date: '2026-12-18', orderId: '402-2', sku: 'S2', qty: 2, reason: 'DEFECTIVE', status: 'Approved' });
  });

  it('adds a payout file up without losing a rupee, and counts units once per item', () => {
    const head = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'order-item-code', 'sku', 'quantity-purchased'];
    const { head: h, lines } = parseSettlement(parseTsv(tsv(head,
      ['777', '01.12.2026 00:00:00 UTC', '08.12.2026 00:00:00 UTC', '10.12.2026 00:00:00 UTC', '1500.00', 'INR', '', '', '', '', '', '', '', '', ''],
      ['777', '', '', '', '', '', 'Order', '402-1', 'ItemPrice', 'Principal', '1000.00', '03.12.2026', 'i1', 'S1', '2'],
      ['777', '', '', '', '', '', 'Order', '402-1', 'ItemFees', 'Commission', '-150.00', '03.12.2026', 'i1', 'S1', '2'],
      ['777', '', '', '', '', '', 'Order', '402-9', 'ItemPrice', 'Principal', '900.00', '03.12.2026', 'i9', 'S1', '1'],
      ['777', '', '', '', '', '', 'Order', '402-9', 'ItemFees', 'Commission', '-135.00', '03.12.2026', 'i9', 'S1', '1'],
      ['777', '', '', '', '', '', 'Refund', '402-3', 'ItemPrice', 'Principal', '-115.00', '04.12.2026', 'i3', 'S1', '1'],
    )));
    expect(h).toEqual({ settlementId: '777', startDate: '2026-12-01', endDate: '2026-12-08', depositDate: '2026-12-10', total: 1500, currency: 'INR' });
    expect(lines).toHaveLength(3);
    expect(lines.find((l) => l.description === 'Principal' && l.txType === 'Order')).toMatchObject({ date: '2026-12-03', sku: 'S1', amount: 1900, qty: 3 });
    expect(lines.find((l) => l.description === 'Commission')).toMatchObject({ amount: -285, qty: 0 });
    expect(Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100).toBe(h!.total);
  });

  it('reads the three vendor reports day by day', () => {
    expect(parseVendorSales({ salesByAsin: [
      { startDate: '2026-12-18', endDate: '2026-12-18', asin: 'B01', orderedUnits: 12, orderedRevenue: { amount: 2400, currencyCode: 'INR' }, shippedUnits: 10, shippedRevenue: { amount: 2000 }, shippedCogs: { amount: 1400, currencyCode: 'INR' }, customerReturns: 1 },
      { startDate: '2026-12-18', asin: 'B02', orderedUnits: 0, shippedUnits: 0 },
    ] })).toEqual([{ kind: 'VS', date: '2026-12-18', asin: 'B01', units: 12, revenue: 2400, shippedUnits: 10, shippedRevenue: 2000, shippedCogs: 1400, returnedUnits: 1, currency: 'INR' }]);
    expect(parseVendorTraffic({ trafficByAsin: [{ startDate: '2026-12-18', asin: 'B01', glanceViews: 88 }] })).toEqual([{ kind: 'VT', date: '2026-12-18', asin: 'B01', pageViews: 88 }]);
    expect(parseVendorInventory({ inventoryByAsin: [{ startDate: '2026-12-18', asin: 'B01', sellableOnHandInventoryUnits: 50, unsellableOnHandInventoryUnits: 2, openPurchaseOrderUnits: 30, sellableOnHandInventoryCost: { amount: 7000 } }] }))
      .toEqual([{ kind: 'V', date: '2026-12-18', sku: 'B01', asin: 'B01', fulfillable: 50, unsellable: 2, reserved: 0, inbound: 30, total: 52, value: 7000 }]);
    expect(fileShape(JSON.stringify({ reportSpecification: { a: 1 }, salesByAsin: [{ asin: 'B01', orderedRevenue: { amount: 5, currencyCode: 'INR' } }] }), 'json')).toBe('salesByAsin[1]: asin, orderedRevenue{amount,currencyCode}');
    expect(fileShape('Order ID\tSKU\r\n402-1\tS1', 'tsv')).toBe('Order ID | SKU');
  });
});

describe('planning what to ask for', () => {
  it('asks a seller for three days every morning and a month the first time', () => {
    const daily = planJobs('seller', '2026-12-26', 'daily');
    expect(daily.filter((j) => j.specKey === 'sales_traffic').map((j) => j.startDate)).toEqual(['2026-12-26', '2026-12-25', '2026-12-24']);
    expect(daily.find((j) => j.specKey === 'orders')).toEqual({ specKey: 'orders', startDate: '2026-12-24', endDate: '2026-12-27' });
    expect(daily.find((j) => j.specKey === 'fba_stock')).toEqual({ specKey: 'fba_stock', startDate: '2026-12-27', endDate: '2026-12-27' });
    expect(daily.map((j) => j.specKey)).toContain('settlement_scan');
    expect(daily[0]).toEqual({ specKey: 'sales_days', startDate: '2026-11-27', endDate: '2026-12-26' });
    const first = planJobs('seller', '2026-12-26', 'backfill');
    expect(first.filter((j) => j.specKey === 'sales_traffic')).toHaveLength(30);
    expect(first.find((j) => j.specKey === 'orders')!.startDate).toBe('2026-11-27');
    expect(first.filter((j) => j.specKey === 'fba_returns')).toHaveLength(2);
  });

  it('asks a vendor in windows of at most 14 days', () => {
    expect(planJobs('vendor', '2026-12-26', 'daily')).toEqual(['vendor_sales', 'vendor_traffic', 'vendor_inventory'].map((specKey) => ({ specKey, startDate: '2026-12-17', endDate: '2026-12-23' })));
    const first = planJobs('vendor', '2026-12-26', 'backfill').filter((j) => j.specKey === 'vendor_sales');
    expect(first).toHaveLength(4);
    expect(first.map((w) => w.startDate).sort()[0]).toBe('2026-10-29');
  });

  it('never asks for a time in the future and switches a vendor to the sourcing view on the second try', () => {
    const now = new Date('2026-12-27T06:00:00Z');
    const orders = reportRequest(SP_SPEC_BY_KEY.get('orders')!, 'A21TJRUUN4KGV', '2026-12-24', '2026-12-27', false, now);
    expect(orders).toEqual({ reportType: 'GET_FLAT_FILE_ALL_ORDERS_DATA_BY_LAST_UPDATE_GENERAL', marketplaceIds: ['A21TJRUUN4KGV'], dataStartTime: '2026-12-24T00:00:00Z', dataEndTime: '2026-12-27T05:58:00Z' });
    const st = reportRequest(SP_SPEC_BY_KEY.get('sales_traffic')!, 'M', '2026-12-25', '2026-12-25', false, now);
    expect(st).toMatchObject({ dataEndTime: '2026-12-25T23:59:59Z', reportOptions: { dateGranularity: 'DAY', asinGranularity: 'CHILD' } });
    expect((reportRequest(SP_SPEC_BY_KEY.get('vendor_sales')!, 'M', '2026-12-20', '2026-12-26', true, now).reportOptions as { distributorView: string }).distributorView).toBe('SOURCING');
  });
});

// ── The worker, against a tiny in-memory database and a pretend Amazon ────────

type Row = Record<string, unknown> & { id: string };
const db: Record<string, Row[]> = {};
let seq = 0;
const match = (r: Row, where: Record<string, unknown> = {}): boolean => Object.entries(where).every(([k, v]) => {
  if (k === 'OR') return (v as Record<string, unknown>[]).some((w) => match(r, w));
  const x = r[k];
  if (v instanceof Date) return x === v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('in' in o) return (o.in as unknown[]).includes(x);
    const cmp = (a: unknown) => (a instanceof Date ? a.getTime() : String(a));
    return (o.gte === undefined || cmp(x) >= cmp(o.gte)) && (o.lte === undefined || cmp(x) <= cmp(o.lte)) && (o.lt === undefined || cmp(x) < cmp(o.lt));
  }
  return x === v;
});
const apply = (r: Row, data: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(data)) r[k] = v && typeof v === 'object' && !(v instanceof Date) && 'increment' in (v as object) ? Number(r[k] ?? 0) + (v as { increment: number }).increment : v;
  r.updatedAt = new Date(); return r;
};
const coll = (name: string) => {
  db[name] = [];
  return {
    findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => db[name].filter((r) => match(r, where)),
    findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => db[name].find((r) => match(r, where)) ?? null,
    findUnique: async ({ where }: { where: { id: string } }) => db[name].find((r) => r.id === where.id) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => { const r = { id: `r${++seq}`, status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: new Date(), updatedAt: new Date(), ...data }; db[name].push(r); return r; },
    createMany: async ({ data }: { data: Record<string, unknown>[] }) => { data.forEach((d) => db[name].push({ id: `r${++seq}`, ...d })); return { count: data.length }; },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => apply(db[name].find((r) => r.id === where.id)!, data),
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => { const m = db[name].filter((r) => match(r, where)); m.forEach((r) => apply(r, data)); return { count: m.length }; },
    deleteMany: async ({ where }: { where: Record<string, unknown> }) => { const before = db[name].length; db[name] = db[name].filter((r) => !match(r, where)); return { count: before - db[name].length }; },
  };
};
let dbSizeMb = 100;
vi.mock('@/lib/prisma', () => ({
  prisma: {
    amazonSellerConnection: coll('conn'), amazonSpJob: coll('jobs'), amazonSpDaily: coll('daily'), amazonSpOrderLine: coll('orders'),
    amazonSpStock: coll('stock'), amazonSpProduct: coll('products'), amazonSpReturn: coll('returns'), amazonSpSettlement: coll('settlements'), amazonSpSettlementLine: coll('lines'),
    $runCommandRaw: async () => ({ dataSize: dbSizeMb, indexSize: 0 }),
  },
}));
vi.mock('../connection', () => ({ getSellerAccessToken: async (id: string) => ({ accessToken: 'tok', endpoint: 'https://sp.test', marketplaceId: 'A21TJRUUN4KGV', sellingPartnerId: id, kind: 'seller' }) }));

const { queueDaily, runSpWorker, pullStatus } = await import('./jobs');

const now = new Date('2026-12-27T06:00:00Z');
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const file = (text: string) => new Response(gzipSync(Buffer.from(text)), { status: 200 });

beforeEach(() => {
  for (const k of Object.keys(db)) db[k] = [];
  dbSizeMb = 100;
  db.conn.push({ id: 'c1', country: 'IN', accountType: 'seller', dataQueuedDay: null, dataBackfilledAt: null });
});

describe('the daily pull', () => {
  it('lines up a month of history once, then nothing more that day', async () => {
    const first = await queueDaily(now);
    expect(first).toMatchObject({ accounts: 1, backfills: 1 });
    expect(db.jobs.filter((j) => j.specKey === 'sales_traffic')).toHaveLength(30);
    expect(db.conn[0].dataQueuedDay).toBe('2026-12-27');
    expect((await queueDaily(now)).queued).toBe(0);
    expect((await queueDaily(new Date('2026-12-27T19:30:00Z'))).queued).toBe(0); // 1 am in India: too early for yesterday
    const next = await queueDaily(new Date('2026-12-28T06:00:00Z'));
    expect(next.backfills).toBe(0);
    expect(next.queued).toBeGreaterThan(0); // only what is not already waiting
    expect(db.jobs.filter((j) => j.specKey === 'sales_traffic')).toHaveLength(31);
  });

  it('asks Amazon, waits, then downloads and saves each kind of file', async () => {
    db.jobs.push(
      { id: 'j1', connectionId: 'c1', specKey: 'sales_traffic', startDate: '2026-12-26', endDate: '2026-12-26', status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: new Date(now.getTime() - 1000) },
      { id: 'j2', connectionId: 'c1', specKey: 'orders', startDate: '2026-12-24', endDate: '2026-12-27', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-ORD', createdAt: new Date(now.getTime() - 1000) },
      { id: 'j3', connectionId: 'c1', specKey: 'fba_returns', startDate: '2026-12-20', endDate: '2026-12-26', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-NONE', createdAt: new Date(now.getTime() - 1000) },
      { id: 'j4', connectionId: 'c1', specKey: 'settlement_scan', startDate: '2026-09-28', endDate: '2026-12-27', status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: new Date(now.getTime() - 500) },
    );
    db.orders.push({ id: 'old', connectionId: 'c1', orderId: '402-1', sku: 'SKU-OLD' });
    const sent: unknown[] = [];
    const amazon = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'POST') { sent.push(JSON.parse(String(init.body))); return reply({ reportId: 'R-ST' }, 202); }
      if (u.endsWith('/reports/R-ORD')) return reply({ processingStatus: 'DONE', reportDocumentId: 'D-ORD' });
      if (u.endsWith('/reports/R-NONE')) return reply({ processingStatus: 'CANCELLED' });
      if (u.endsWith('/reports/R-ST')) return reply({ processingStatus: 'IN_PROGRESS' });
      if (u.endsWith('/reports/R-SET')) return reply({ processingStatus: 'DONE', reportDocumentId: 'D-SET' });
      if (u.includes('/reports?reportTypes=GET_V2_SETTLEMENT')) return reply({ reports: [{ reportId: 'R-SET', dataStartTime: '2026-12-01T00:00:00Z', dataEndTime: '2026-12-08T00:00:00Z' }] });
      if (u.endsWith('/documents/D-ORD')) return reply({ url: 'https://files.test/ord', compressionAlgorithm: 'GZIP' });
      if (u.endsWith('/documents/D-SET')) return reply({ url: 'https://files.test/set' });
      if (u === 'https://files.test/ord') return file(tsv(['amazon-order-id', 'purchase-date', 'sku', 'quantity', 'item-price'], ['402-1', '2026-12-26T05:00:00+00:00', 'SKU-1', '1', '500']));
      if (u === 'https://files.test/set') return file(tsv(['settlement-id', 'total-amount', 'currency', 'transaction-type', 'amount-type', 'amount-description', 'amount', 'posted-date', 'sku'], ['777', '500', 'INR', '', '', '', '', '', ''], ['777', '', '', 'Order', 'ItemPrice', 'Principal', '500', '2026-12-03', 'SKU-1']));
      return reply({ errors: [{ message: `unexpected ${u}` }] }, 500);
    });
    const r1 = await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(r1).toMatchObject({ submitted: 1, saved: 3, failed: 0 });
    expect(sent[0]).toMatchObject({ reportType: 'GET_SALES_AND_TRAFFIC_REPORT', marketplaceIds: ['A21TJRUUN4KGV'] });
    expect(db.orders.map((o) => o.sku)).toEqual(['SKU-1']); // the order was replaced whole
    expect(db.jobs.find((j) => j.id === 'j3')).toMatchObject({ status: 'SAVED', rows: 0 });
    expect(db.jobs.find((j) => j.specKey === 'settlement')).toMatchObject({ status: 'PENDING', reportId: 'R-SET' });
    expect(db.conn[0].dataSyncedAt).toBeInstanceOf(Date);

    const r2 = await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(r2).toMatchObject({ saved: 1, waiting: 1 });
    expect(db.settlements[0]).toMatchObject({ settlementId: '777', total: 500, reportId: 'R-SET' });
    expect(db.lines).toHaveLength(1);
    // a second scan does not line the same payout up again
    db.jobs.push({ id: 'j5', connectionId: 'c1', specKey: 'settlement_scan', startDate: '2026-09-28', endDate: '2026-12-27', status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: now });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(db.jobs.filter((j) => j.specKey === 'settlement')).toHaveLength(1);
    expect((await pullStatus(now)).get('c1')).toMatchObject({ waiting: 1, failed: 0 });
  });

  it('leaves an account alone for the rest of the run when Amazon throttles it, and gives up after three real failures', async () => {
    db.conn.push({ id: 'c2', country: 'IN', accountType: 'seller' });
    db.jobs.push(
      { id: 'a', connectionId: 'c1', specKey: 'listings', startDate: '2026-12-27', endDate: '2026-12-27', status: 'QUEUED', attempts: 0, checks: 0, alt: false, createdAt: new Date(1) },
      { id: 'b', connectionId: 'c1', specKey: 'fba_stock', startDate: '2026-12-27', endDate: '2026-12-27', status: 'QUEUED', attempts: 0, checks: 0, alt: false, createdAt: new Date(2) },
      { id: 'c', connectionId: 'c2', specKey: 'fba_stock', startDate: '2026-12-27', endDate: '2026-12-27', status: 'QUEUED', attempts: 2, checks: 0, alt: false, createdAt: new Date(3) },
    );
    let calls = 0;
    const amazon = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? '{}')) as { reportType?: string };
      return body.reportType === 'GET_MERCHANT_LISTINGS_ALL_DATA' ? reply({ errors: [{ message: 'slow down' }] }, 429) : reply({ errors: [{ message: 'Access to requested resource is denied.' }] }, 403);
    });
    const r = await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(calls).toBe(2); // job b was not sent after the 429
    expect(db.jobs.find((j) => j.id === 'a')).toMatchObject({ status: 'QUEUED', attempts: 0 });
    expect(String(db.jobs.find((j) => j.id === 'a')!.error)).toMatch(/slow down/);
    expect(r.throttled).toBe(1);
    expect(db.jobs.find((j) => j.id === 'c')!.status).toBe('FAILED');
    expect(String(db.conn[1].dataError)).toMatch(/fba_stock: Amazon refused/);
    expect(r.failed).toBe(1);
  });

  it('retries a vendor report in the sourcing view, and stops when the database is nearly full', async () => {
    db.conn[0].accountType = 'vendor';
    db.jobs.push({ id: 'v', connectionId: 'c1', specKey: 'vendor_sales', startDate: '2026-12-01', endDate: '2026-12-14', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-V', createdAt: now });
    const views: string[] = [];
    const amazon = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') { views.push((JSON.parse(String(init.body)) as { reportOptions: { distributorView: string } }).reportOptions.distributorView); return reply({ reportId: 'R-V2' }); }
      return reply({ processingStatus: String(u).endsWith('R-V') ? 'FATAL' : 'IN_QUEUE' });
    });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(views).toEqual(['SOURCING']);
    expect(db.jobs[0]).toMatchObject({ status: 'PENDING', alt: true, reportId: 'R-V2' });
    dbSizeMb = 450;
    const stopped = await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(stopped.storageFull).toMatch(/paused/);
  });
});

describe('order of asking and the month of day totals', () => {
  it('asks for the one-a-day reports before sales by product, newest day first', async () => {
    const job = (id: string, specKey: string, startDate: string, at: number) => ({ id, connectionId: 'c1', specKey, startDate, endDate: startDate, status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: new Date(at) });
    db.jobs.push(job('s1', 'sales_traffic', '2026-12-24', 1), job('s2', 'sales_traffic', '2026-12-26', 2), job('o', 'orders', '2026-12-24', 3), job('l', 'listings', '2026-12-27', 4));
    const asked: string[] = [];
    const amazon = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body)) as { reportType: string; dataStartTime: string };
      asked.push(`${b.reportType.slice(4, 12)} ${b.dataStartTime.slice(0, 10)}`);
      return asked.length > 3 ? reply({ errors: [{ message: 'slow down' }] }, 429) : reply({ reportId: `R${asked.length}` });
    });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(asked).toEqual(['FLAT_FIL 2026-12-24', 'MERCHANT 2026-12-27', 'SALES_AN 2026-12-26', 'SALES_AN 2026-12-24']);
    expect(db.jobs.find((j) => j.id === 's1')).toMatchObject({ status: 'QUEUED', attempts: 0 });
  });

  it('keeps only the day totals from the month report and leaves product rows alone', async () => {
    db.daily.push({ id: 'p', connectionId: 'c1', kind: 'ST', date: '2026-12-25', asin: 'B0C1', units: 4 }, { id: 't', connectionId: 'c1', kind: 'ST', date: '2026-12-25', asin: '*', units: 1 });
    db.jobs.push({ id: 'm', connectionId: 'c1', specKey: 'sales_days', startDate: '2026-11-27', endDate: '2026-12-26', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-M', createdAt: now });
    const day = (date: string, units: number) => ({ date, salesByDate: { unitsOrdered: units, orderedProductSales: { amount: units * 100, currencyCode: 'INR' } }, trafficByDate: { sessions: 10 } });
    const amazon = vi.fn(async (u: string | URL | Request) => {
      const url = String(u);
      if (url.endsWith('/reports/R-M')) return reply({ processingStatus: 'DONE', reportDocumentId: 'D-M' });
      if (url.endsWith('/documents/D-M')) return reply({ url: 'https://files.test/m' });
      return file(JSON.stringify({ salesAndTrafficByDate: [day('2026-12-25', 7), day('2026-12-26', 9)], salesAndTrafficByAsin: [{ parentAsin: 'B0P', salesByAsin: { unitsOrdered: 16 } }] }));
    });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(db.daily.filter((d) => d.asin === '*').map((d) => [d.date, d.units]).sort()).toEqual([['2026-12-25', 7], ['2026-12-26', 9]]);
    expect(db.daily.find((d) => d.id === 'p')).toBeTruthy();
  });
});

describe('what the first live run taught', () => {
  it('asks a vendor again without the newest days when Amazon cannot build them', async () => {
    db.conn[0].accountType = 'vendor';
    db.jobs.push({ id: 'v', connectionId: 'c1', specKey: 'vendor_traffic', startDate: '2026-12-13', endDate: '2026-12-26', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-V', createdAt: now });
    const ends: string[] = [];
    const amazon = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') { ends.push((JSON.parse(String(init.body)) as { dataEndTime: string }).dataEndTime.slice(0, 10)); return reply({ reportId: 'R-V' }); }
      return reply({ processingStatus: 'FATAL' });
    });
    for (let i = 0; i < 6; i++) await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(ends).toEqual(['2026-12-24', '2026-12-22', '2026-12-20', '2026-12-18', '2026-12-18']); // the last try is the other view
    expect(db.jobs[0].status).toBe('FAILED');
  });

  it('never asks for payout statements older than Amazon lists', async () => {
    db.jobs.push({ id: 's', connectionId: 'c1', specKey: 'settlement_scan', startDate: '2026-09-28', endDate: '2026-12-27', status: 'QUEUED', attempts: 0, checks: 0, alt: false, reportId: null, createdAt: now });
    let asked = '';
    const amazon = vi.fn(async (u: string | URL | Request) => { asked = decodeURIComponent(String(u)); return reply({ reports: [] }); });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(asked).toContain('createdSince=2026-09-30T00:00:00Z');
    expect(db.jobs[0].status).toBe('SAVED');
  });
});

describe('FBA stock in India', () => {
  it('tries the all-inventory report when Amazon cannot build the usual one', async () => {
    db.jobs.push({ id: 'f', connectionId: 'c1', specKey: 'fba_stock', startDate: '2026-12-27', endDate: '2026-12-27', status: 'PENDING', attempts: 1, checks: 0, alt: false, reportId: 'R-F', createdAt: now });
    const types: string[] = [];
    const amazon = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') { types.push((JSON.parse(String(init.body)) as { reportType: string }).reportType); return reply({ reportId: 'R-F2' }); }
      return reply({ processingStatus: 'FATAL' });
    });
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(types).toEqual(['GET_FBA_MYI_ALL_INVENTORY_DATA']);
    await runSpWorker(60_000, amazon as unknown as typeof fetch, now);
    expect(db.jobs[0].status).toBe('FAILED');
  });
});
