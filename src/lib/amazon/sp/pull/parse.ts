// Turns Amazon's report files into the trimmed rows Desk keeps. Pure functions: no Amazon calls, no database.
// Tab-separated files differ a little between stores, so columns are found by name and missing ones are tolerated.

export type Tsv = Record<string, string>[];

/** Header names are lower-cased and anything that is not a letter or digit becomes "-", so "Order ID" = "order-id". */
export function parseTsv(text: string): Tsv {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  // a few reports (the stock ledger) come with commas and quotes instead of tabs
  // and the ledger wraps every value in quotes even when it uses tabs
  const bare = (c: string) => (c.length > 1 && c.startsWith('"') && c.endsWith('"') ? c.slice(1, -1).replace(/""/g, '"') : c);
  const split = lines[0].includes('\t') || !lines[0].includes(',') ? (l: string) => l.split('\t').map((c) => bare(c.trim())) : splitCsv;
  const head = split(lines[0]).map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const row: Record<string, string> = {};
    head.forEach((h, i) => { if (h) row[h] = (cells[i] ?? '').trim(); });
    return row;
  });
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cell); cell = ''; }
    else cell += c;
  }
  out.push(cell);
  return out;
}

export const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const int = (v: unknown) => Math.round(num(v));
const text = (v: unknown, max = 200): string | null => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const money = (v: unknown): number => num((v as { amount?: unknown } | null | undefined)?.amount);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The calendar day and hour of a moment on the store's own clock. */
export function localDayHour(at: Date, timeZone: string): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 };
}

/** yyyy-MM-dd from the date styles Amazon uses: ISO, 20.12.2026, 20/12/2026, 20-Dec-2026. Null when unreadable. */
export function toDay(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ,]+(\d{4})/.exec(s);
  if (m) {
    const month = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3;
    if (Number.isInteger(month) && month >= 0) return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const t = Date.parse(s.replace(/ UTC$/, 'Z'));
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

// ── Seller: sales and traffic (JSON, one report per day) ──────────────────────

export interface DailyRow {
  kind: 'ST' | 'VS' | 'VT'; date: string; asin: string; parentAsin?: string | null; sku?: string | null;
  units?: number; revenue?: number; orderItems?: number; sessions?: number; pageViews?: number; buyBox?: number | null;
  shippedUnits?: number; shippedRevenue?: number; shippedCogs?: number; returnedUnits?: number; currency?: string | null;
}

type Json = Record<string, unknown>;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Json[] : []);
const obj = (v: unknown): Json => (v && typeof v === 'object' ? v as Json : {});

/** The day's total (asin "*") and one row per product that had a sale or a visit. */
export function parseSalesTraffic(json: unknown, day: string): DailyRow[] {
  const j = obj(json);
  const rows: DailyRow[] = [];
  for (const d of list(j.salesAndTrafficByDate)) {
    const s = obj(d.salesByDate), t = obj(d.trafficByDate);
    rows.push({
      kind: 'ST', date: toDay(d.date) ?? day, asin: '*',
      units: int(s.unitsOrdered), revenue: round2(money(s.orderedProductSales)), orderItems: int(s.totalOrderItems),
      sessions: int(t.sessions), pageViews: int(t.pageViews), buyBox: t.buyBoxPercentage == null ? null : num(t.buyBoxPercentage),
      currency: text(obj(s.orderedProductSales).currencyCode, 3),
    });
  }
  for (const a of list(j.salesAndTrafficByAsin)) {
    const s = obj(a.salesByAsin), t = obj(a.trafficByAsin);
    const row: DailyRow = {
      kind: 'ST', date: day, asin: String(a.childAsin ?? a.parentAsin ?? '').trim(), parentAsin: text(a.parentAsin, 20), sku: text(a.sku, 80),
      units: int(s.unitsOrdered), revenue: round2(money(s.orderedProductSales)), orderItems: int(s.totalOrderItems),
      sessions: int(t.sessions), pageViews: int(t.pageViews), buyBox: t.buyBoxPercentage == null ? null : num(t.buyBoxPercentage),
      currency: text(obj(s.orderedProductSales).currencyCode, 3),
    };
    if (row.asin && (row.units || row.revenue || row.sessions || row.pageViews)) rows.push(row);
  }
  return rows;
}

// ── Seller: orders ────────────────────────────────────────────────────────────

export interface OrderLine {
  orderId: string; sku: string; asin: string | null; purchasedAt: Date; date: string; hour: number;
  status: string | null; itemStatus: string | null; channel: string | null; salesChannel: string | null;
  qty: number; price: number; tax: number; shipping: number; promo: number; currency: string | null;
  state: string | null; city: string | null; b2b: boolean;
}

/** One row per order item. Buyer name, street address and pin code are never read. */
export function parseOrders(rows: Tsv, timeZone: string): OrderLine[] {
  const out: OrderLine[] = [];
  for (const r of rows) {
    const orderId = r['amazon-order-id'], sku = r.sku;
    const at = new Date(r['purchase-date'] ?? '');
    if (!orderId || !sku || Number.isNaN(at.getTime())) continue;
    out.push({
      orderId, sku: sku.slice(0, 80), asin: text(r.asin, 20), purchasedAt: at, ...localDayHour(at, timeZone),
      status: text(r['order-status'], 30), itemStatus: text(r['item-status'], 30),
      channel: text(r['fulfillment-channel'], 20), salesChannel: text(r['sales-channel'], 40),
      qty: int(r.quantity), price: round2(num(r['item-price'])), tax: round2(num(r['item-tax'])),
      shipping: round2(num(r['shipping-price'])), promo: round2(num(r['item-promotion-discount']) + num(r['ship-promotion-discount'])),
      currency: text(r.currency, 3), state: text(r['ship-state'], 60)?.toUpperCase() ?? null, city: text(r['ship-city'], 60)?.toUpperCase() ?? null,
      b2b: /^true$/i.test(r['is-business-order'] ?? ''),
    });
  }
  return out;
}

// ── Seller: stock and catalogue ───────────────────────────────────────────────

export interface StockRow { kind: 'F' | 'V'; date: string; sku: string; asin: string | null; fulfillable: number; unsellable: number; reserved: number; inbound: number; total: number; value?: number | null }

export function parseFbaStock(rows: Tsv, day: string): StockRow[] {
  return rows.filter((r) => r.sku).map((r) => {
    const inbound = int(r['afn-inbound-working-quantity']) + int(r['afn-inbound-shipped-quantity']) + int(r['afn-inbound-receiving-quantity']);
    return {
      kind: 'F' as const, date: day, sku: r.sku.slice(0, 80), asin: text(r.asin, 20),
      fulfillable: int(r['afn-fulfillable-quantity']), unsellable: int(r['afn-unsellable-quantity']), reserved: int(r['afn-reserved-quantity']),
      inbound, total: int(r['afn-total-quantity']),
    };
  }).filter((r) => r.total > 0 || r.inbound > 0 || r.fulfillable > 0);
}

export interface ProductRow { sku: string; asin: string | null; name: string | null; price: number | null; mfnQty: number | null; status: string | null; channel: string | null }

export function parseListings(rows: Tsv): ProductRow[] {
  return rows.filter((r) => r['seller-sku']).map((r) => ({
    sku: r['seller-sku'].slice(0, 80), asin: text(r.asin1 ?? r.asin, 20), name: text(r['item-name'], 250),
    price: r.price ? round2(num(r.price)) : null, mfnQty: r.quantity ? int(r.quantity) : null,
    status: text(r.status, 30), channel: text(r['fulfillment-channel'] ?? r['fulfilment-channel'], 30),
  }));
}

// ── Seller: returns ───────────────────────────────────────────────────────────

export interface ReturnRow { channel: 'FBA' | 'MFN'; date: string; orderId: string | null; sku: string | null; asin: string | null; qty: number; reason: string | null; disposition: string | null; status: string | null }

/** Customer comments are left out on purpose: they are free text a buyer wrote. */
export function parseFbaReturns(rows: Tsv): ReturnRow[] {
  const out: ReturnRow[] = [];
  for (const r of rows) {
    const date = toDay(r['return-date']);
    if (!date) continue;
    out.push({ channel: 'FBA', date, orderId: text(r['order-id'], 30), sku: text(r.sku, 80), asin: text(r.asin, 20), qty: int(r.quantity) || 1, reason: text(r.reason, 60), disposition: text(r['detailed-disposition'], 40), status: text(r.status, 40) });
  }
  return out;
}

export function parseMfnReturns(rows: Tsv): ReturnRow[] {
  const out: ReturnRow[] = [];
  for (const r of rows) {
    const date = toDay(r['return-request-date']);
    if (!date) continue;
    out.push({ channel: 'MFN', date, orderId: text(r['order-id'], 30), sku: text(r['merchant-sku'], 80), asin: text(r.asin, 20), qty: int(r['return-quantity']) || 1, reason: text(r['return-reason'], 60), disposition: text(r.resolution, 40), status: text(r['return-request-status'], 40) });
  }
  return out;
}

// ── Seller: reimbursements and stock lost or damaged at Amazon ────────────────

export interface ReimbursementRow { date: string; reimbursementId: string; caseId: string | null; orderId: string | null; reason: string | null; sku: string | null; asin: string | null; amount: number; qtyCash: number; qtyStock: number; qty: number; currency: string | null }

/** One row per reimbursement line: what Amazon paid, or gave back as stock, for units it lost or damaged. */
export function parseReimbursements(rows: Tsv): ReimbursementRow[] {
  const out: ReimbursementRow[] = [];
  for (const r of rows) {
    const date = toDay(r['approval-date']), id = r['reimbursement-id'];
    if (!date || !id) continue;
    const qtyCash = int(r['quantity-reimbursed-cash']), qtyStock = int(r['quantity-reimbursed-inventory']);
    out.push({
      date, reimbursementId: id.slice(0, 40), caseId: text(r['case-id'], 40), orderId: text(r['amazon-order-id'], 30), reason: text(r.reason, 60), sku: text(r.sku, 80), asin: text(r.asin, 20),
      amount: round2(num(r['amount-total'])), qtyCash, qtyStock, qty: int(r['quantity-reimbursed-total']) || qtyCash + qtyStock, currency: text(r['currency-unit'], 3),
    });
  }
  return out;
}

export interface LedgerRow { month: string; sku: string; asin: string | null; lost: number; found: number; damaged: number; disposed: number }

/**
 * Amazon's stock ledger for one calendar month, added up per product. Only what went missing matters here, so products
 * with nothing lost, found, damaged or disposed of are dropped. The month comes from the request, not from the file's
 * dates, which Amazon writes differently from store to store.
 */
export function parseLedger(rows: Tsv, month: string): LedgerRow[] {
  type Two = { out: number; in: number };
  const two = (): Two => ({ out: 0, in: 0 });
  const add = (t: Two, v: number) => { if (v < 0) t.out -= v; else t.in += v; };
  const sums = new Map<string, { asin: string | null; lost: Two; found: Two; damaged: Two; disposed: Two }>();
  for (const r of rows) {
    const sku = (r.msku || r.sku || '').slice(0, 80);
    if (!sku) continue;
    const e = sums.get(sku) ?? { asin: text(r.asin, 20), lost: two(), found: two(), damaged: two(), disposed: two() };
    add(e.lost, num(r.lost)); add(e.found, num(r.found)); add(e.damaged, num(r.damaged)); add(e.disposed, num(r.disposed));
    sums.set(sku, e);
  }
  // Amazon writes units leaving a pile as negative numbers, and a damaged unit shows twice: out of the sellable pile and
  // into the damaged one. So only the "out" side is counted; a file with plain positive counts is read as it is.
  const gone = (t: Two) => Math.round(t.out || t.in);
  return [...sums.entries()].map(([sku, e]) => ({ month, sku, asin: e.asin, lost: gone(e.lost), found: Math.round(e.found.in || e.found.out), damaged: gone(e.damaged), disposed: gone(e.disposed) }))
    .filter((e) => e.lost || e.found || e.damaged || e.disposed);
}

// ── Seller: settlements ───────────────────────────────────────────────────────

export interface SettlementHead { settlementId: string; startDate: string | null; endDate: string | null; depositDate: string | null; total: number; currency: string | null }
export interface SettlementLine { date: string; sku: string | null; txType: string; amountType: string; description: string; amount: number; qty: number }

/**
 * A payout file has one summary line and then one line per amount. The amounts are added up by posted day, product,
 * transaction type and kind of amount, so the sum of the lines still equals the payout.
 */
export function parseSettlement(rows: Tsv): { head: SettlementHead | null; lines: SettlementLine[] } {
  let head: SettlementHead | null = null;
  const sums = new Map<string, SettlementLine>();
  const orderItems = new Set<string>();
  for (const r of rows) {
    const id = r['settlement-id'];
    if (!id) continue;
    if (!head) head = { settlementId: id, startDate: null, endDate: null, depositDate: null, total: 0, currency: null };
    if (r['total-amount'] && !r['transaction-type']) {
      head.startDate = toDay(r['settlement-start-date']); head.endDate = toDay(r['settlement-end-date']); head.depositDate = toDay(r['deposit-date']);
      head.total = round2(num(r['total-amount'])); head.currency = text(r.currency, 3);
      continue;
    }
    const date = toDay(r['posted-date-time'] || r['posted-date']) ?? head.endDate ?? '';
    const line = { date, sku: text(r.sku, 80), txType: r['transaction-type'] || 'Other', amountType: r['amount-type'] || 'Other', description: (r['amount-description'] || 'Other').slice(0, 80) };
    const key = [line.date, line.sku ?? '', line.txType, line.amountType, line.description].join('\u0001');
    const sum = sums.get(key) ?? { ...line, amount: 0, qty: 0 };
    sum.amount += num(r.amount);
    // quantity repeats on every amount line of an order item: count it once per item
    const item = `${r['order-id']}|${r['order-item-code']}|${line.txType}`;
    if (line.description === 'Principal' && r['order-item-code'] && !orderItems.has(item)) { orderItems.add(item); sum.qty += int(r['quantity-purchased']); }
    sums.set(key, sum);
  }
  const lines = [...sums.values()].map((l) => ({ ...l, amount: round2(l.amount) })).filter((l) => l.amount !== 0 || l.qty !== 0);
  return { head, lines };
}

// ── Vendor (JSON, day by day) ─────────────────────────────────────────────────

export function parseVendorSales(json: unknown): DailyRow[] {
  return list(obj(json).salesByAsin).map((r): DailyRow => ({
    kind: 'VS', date: toDay(r.startDate) ?? '', asin: String(r.asin ?? '').trim(),
    units: int(r.orderedUnits), revenue: round2(money(r.orderedRevenue)),
    shippedUnits: int(r.shippedUnits), shippedRevenue: round2(money(r.shippedRevenue)), shippedCogs: round2(money(r.shippedCogs)),
    returnedUnits: int(r.customerReturns), currency: text(obj(r.shippedCogs).currencyCode ?? obj(r.orderedRevenue).currencyCode, 3),
  })).filter((r) => r.date && r.asin && (r.units || r.revenue || r.shippedUnits || r.shippedCogs || r.returnedUnits));
}

export function parseVendorTraffic(json: unknown): DailyRow[] {
  return list(obj(json).trafficByAsin).map((r): DailyRow => ({ kind: 'VT', date: toDay(r.startDate) ?? '', asin: String(r.asin ?? '').trim(), pageViews: int(r.glanceViews) }))
    .filter((r) => r.date && r.asin && r.pageViews);
}

export function parseVendorInventory(json: unknown): StockRow[] {
  // Amazon names these "...InventoryUnits" / "...InventoryCost"; the shorter names are kept in case a store differs
  return list(obj(json).inventoryByAsin).map((r): StockRow => {
    const fulfillable = int(r.sellableOnHandInventoryUnits ?? r.sellableOnHandUnits), unsellable = int(r.unsellableOnHandInventoryUnits ?? r.unsellableOnHandUnits), inbound = int(r.openPurchaseOrderUnits);
    const cost = r.sellableOnHandInventoryCost ?? r.sellableOnHandInventory;
    const asin = String(r.asin ?? '').trim();
    return { kind: 'V', date: toDay(r.startDate) ?? '', sku: asin, asin, fulfillable, unsellable, reserved: 0, inbound, total: fulfillable + unsellable, value: cost == null ? null : round2(money(cost)) };
  }).filter((r) => r.date && r.sku && (r.total > 0 || r.inbound > 0));
}

/** The column or field names of a report, never its values: logged once per file so a store that names things differently shows up. */
export function fileShape(file: string, format: 'json' | 'tsv'): string {
  try {
    if (format === 'tsv') return file.slice(0, 4000).split(/\r?\n/)[0].split('\t').map((h) => h.trim()).join(' | ').slice(0, 1200);
    const j = obj(JSON.parse(file));
    return Object.entries(j).filter(([k]) => k !== 'reportSpecification').map(([k, v]) => {
      const first = obj(Array.isArray(v) ? v[0] : v);
      const inner = Object.entries(first).map(([f, x]) => (x && typeof x === 'object' && !Array.isArray(x) ? `${f}{${Object.keys(x as object).filter((n) => !n.endsWith('B2B')).slice(0, 12).join(',')}}` : f));
      return `${k}${Array.isArray(v) ? `[${v.length}]` : ''}: ${inner.join(', ')}`;
    }).join(' || ').slice(0, 1200);
  } catch { return 'unreadable'; }
}
