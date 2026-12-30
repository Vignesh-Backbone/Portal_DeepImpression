/**
 * Salpido's Cocoblu workbook, as saved to Google Drive every working day, turned into the data tabs of the
 * Marketplace Dashboard page (see marketDashboard.ts). Cocoblu is an Amazon vendor (1P) partner: it buys on purchase
 * orders and sells on Amazon.in, and sends one workbook a day with three sheets:
 *
 *   Sales_Inv_Open PO_Salpido_30-Dec-2026.xlsx
 *     sale   units sold per product (ASIN), one column per day of the month so far
 *     inv    stock at Amazon per product, sellable and unsellable, by age, on the day before
 *     po     purchase orders still open: ordered, confirmed, received and what is left to deliver
 *
 * The workbook has units and no rupee values. A day's rupee value comes from the Amazon vendor figures (Kwick
 * Metrics, through the brand's daily files) where they already hold that day; the newest days show units alone.
 * Nothing here touches the network: the caller hands in the rows of each sheet.
 */
import type { Tabs } from '@/lib/marketDashboard';
import { INV_HEAD, KAM_HEAD, PRODUCTS_HEAD, dayOf, num } from '@/lib/flipkartRaw';

export const COCOBLU = 'Amazon (Cocoblu)';
type Cells = Record<string, unknown>;
type Row = unknown[];
/** One day's workbook. `sale` as rows of cells with its headings first; the other two sheets keyed by heading. */
export interface CocobluBook { day: string; sale: Row[]; inv: Cells[]; po: Cells[] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const text = (v: unknown) => String(v ?? '').trim();
const shift = (d: string, by: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + by * 864e5).toISOString().slice(0, 10);

/** The day a workbook was sent, from its name. Null when the file is not one of the brand's workbooks. */
export function cocobluFile(prefix: string, name: string): { day: string } | null {
  if (!name.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  // a copy saved twice carries " (1)" before the ending
  const m = /^(\d{1,2})-([A-Za-z]{3})[A-Za-z]*-(\d{4})(?:\s*\(\d+\))?(?:\.xlsx?)?$/i.exec(name.slice(prefix.length).trim());
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  return { day: `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` };
}

export interface CocobluSale { date: string; asin: string; units: number }

/**
 * Every day's units once. Each workbook holds the month so far, so a day is taken whole from the workbook sent last
 * that has a column for it. A workbook with no product rows changes nothing.
 */
export function cocobluSales(books: CocobluBook[]): CocobluSale[] {
  const byDay = new Map<string, CocobluSale[]>();
  for (const b of [...books].sort((x, y) => x.day.localeCompare(y.day))) {
    const head = b.sale[0] ?? [], at = head.map((h) => text(h).toLowerCase()).indexOf('asin');
    const days = head.map((h, i) => ({ i, date: /^total$/i.test(text(h)) ? '' : dayOf(h) })).filter((c) => c.date);
    const rows = b.sale.slice(1).filter((r) => Array.isArray(r) && /^[A-Z0-9]{10}$/i.test(text(r[at])));
    if (at < 0 || !days.length || !rows.length) continue;
    for (const c of days) byDay.set(c.date, rows.map((r) => ({ date: c.date, asin: text(r[at]).toUpperCase(), units: num(r[c.i]) })).filter((s) => s.units !== 0));
  }
  return [...byDay.keys()].sort().flatMap((d) => byDay.get(d)!);
}

/** The days the workbooks have a column for, with or without sales. */
export function cocobluDays(books: CocobluBook[]): Set<string> {
  const days = new Set<string>();
  for (const b of books) {
    const head = b.sale[0] ?? [], at = head.map((h) => text(h).toLowerCase()).indexOf('asin');
    if (at < 0 || !b.sale.slice(1).some((r) => Array.isArray(r) && /^[A-Z0-9]{10}$/i.test(text(r[at])))) continue;
    for (const h of head) { const d = /^total$/i.test(text(h)) ? '' : dayOf(h); if (d) days.add(d); }
  }
  return days;
}

export interface CocobluPo { po: string; date: string; asin: string; product: string; fc: string; status: string; submitted: number; confirmed: number; received: number; cancelled: number; open: number }

/** The purchase orders of the newest workbook: every line Cocoblu still lists, with what is left to deliver. */
export function cocobluPos(book: CocobluBook | undefined): CocobluPo[] {
  return (book?.po ?? []).map((r) => ({
    po: text(r.po_number), date: dayOf(r.created_date), asin: text(r.isbn ?? r.asin).toUpperCase(), product: text(r.item_name), fc: text(r.fc), status: text(r.po_status),
    submitted: num(r.submitted), confirmed: num(r.confirmed), received: num(r.recv), cancelled: num(r.cancelled), open: num(r['Open PO']),
  })).filter((p) => p.po && p.asin);
}

/** A purchase-order line under the page's own headings, whatever they are called there. */
const PO_CELL: [RegExp, (p: CocobluPo) => unknown][] = [
  [/portal|platform|channel/, () => COCOBLU], [/^po$|po_?(number|no|id)|order_?(number|no|id)/, (p) => p.po], [/date/, (p) => p.date],
  [/sku|asin|isbn/, (p) => p.asin], [/product|item|name|title/, (p) => p.product], [/^fc$|warehouse|location|ship_?to/, (p) => p.fc], [/status/, (p) => p.status],
  [/cancel/, (p) => p.cancelled], [/open|pending|balance|remain/, (p) => p.open], [/recv|receiv|grn/, (p) => p.received], [/confirm|accept/, (p) => p.confirmed],
  [/submit|order|request|qty|quantity|units/, (p) => p.submitted],
];
export function openPoTab(head: Row | undefined, pos: CocobluPo[]): Row[] | null {
  if (!head?.length) return null;
  return [head, ...pos.map((p) => head.map((h) => { const name = text(h).toLowerCase(), hit = PO_CELL.find(([re]) => re.test(name)); return hit ? hit[1](p) : ''; }))];
}

/** The rupee value and units Amazon's vendor figures hold for a product on a day, keyed `date|ASIN`. */
export type VendorDay = Map<string, { revenue: number; units: number }>;

/**
 * The brand's daily files without their Cocoblu sales rows, which are kept aside as the rupee values per product and
 * day. Those rows are not laid over the page themselves: the workbook's units are, carrying these values.
 */
export function vendorValues(files: Tabs[], covered?: Set<string>): { rest: Tabs[]; values: VendorDay; names: Map<string, string> } {
  const values: VendorDay = new Map(), names = new Map<string, string>();
  const rest = files.map((f) => {
    const out: Tabs = { ...f }, t = f.DB_SkuDaily, p = f.DB_Products, k = f.KAM_Upload;
    // units the earlier daily run saved for days the workbooks hold: the workbooks' own are the ones shown, once
    if (covered?.size && Array.isArray(k) && Array.isArray(k[0])) {
      const portal = k[0].map(String).indexOf('portal');
      const kept = k.filter((r, i) => i === 0 || portal < 0 || text(r[portal]) !== COCOBLU || !covered.has(dayOf(r[0])));
      if (kept.length > 1) out.KAM_Upload = kept; else delete out.KAM_Upload;
    }
    if (Array.isArray(p) && Array.isArray(p[0])) {
      const h = p[0].map(String), sku = h.indexOf('sku'), name = h.indexOf('product');
      for (const r of p.slice(1)) if (sku >= 0 && name >= 0 && text(r[name])) names.set(text(r[sku]).toUpperCase(), text(r[name]));
      delete out.DB_Products;
    }
    if (!Array.isArray(t) || !Array.isArray(t[0])) return out;
    const h = t[0].map(String), portal = h.indexOf('portal'), sku = h.indexOf('sku'), rev = h.indexOf('revenue'), units = h.indexOf('units');
    if (portal < 0 || sku < 0) return out;
    const keep = [t[0]];
    for (const r of t.slice(1)) {
      if (text(r[portal]) !== COCOBLU || text(r[sku]) === 'ADS-NOT-LINKED') { keep.push(r); continue; }
      values.set(`${dayOf(r[0])}|${text(r[sku]).toUpperCase()}`, { revenue: num(r[rev]), units: num(r[units]) });
    }
    if (keep.length > 1) out.DB_SkuDaily = keep; else { delete out.DB_SkuDaily; delete out.DB_PnL_Daily; }
    return out;
  }).filter((f) => Object.keys(f).length);
  return { rest, values, names };
}

/**
 * The workbooks as the page's tabs. `daily`: the units per product and day, laid over the page's own. `replace`: the
 * products, today's stock and the open purchase orders, which take the place of the page's.
 */
export function cocobluTabs(books: CocobluBook[], opts: { values?: VendorDay; names?: Map<string, string>; poHead?: Row; coverTarget?: number } = {}): { daily: Tabs; replace: Tabs; lastDay: string } {
  const sales = cocobluSales(books), newest = [...books].sort((x, y) => x.day.localeCompare(y.day)).pop();
  const pos = cocobluPos(newest), names = new Map<string, string>(opts.names ?? []), category = new Map<string, string>();
  for (const p of pos) if (p.product && !names.has(p.asin)) names.set(p.asin, p.product);
  for (const b of books) {
    const head = (b.sale[0] ?? []).map((h) => text(h).toLowerCase()), at = head.indexOf('asin'), d = head.indexOf('item_description');
    for (const r of b.sale.slice(1)) if (at >= 0 && d >= 0 && text(r[d]) && /^[A-Z0-9]{10}$/i.test(text(r[at])) && !names.has(text(r[at]).toUpperCase())) names.set(text(r[at]).toUpperCase(), text(r[d]));
  }
  const nameOf = (asin: string) => names.get(asin) ?? asin;

  const kam: Row[] = [KAM_HEAD];
  for (const s of sales) {
    const v = opts.values?.get(`${s.date}|${s.asin}`);
    // the vendor figures' value for the day, scaled to the workbook's units when the two counts differ
    const revenue = v && v.units > 0 ? Math.round((v.revenue * s.units / v.units) * 100) / 100 : 0;
    kam.push([s.date, COCOBLU, s.asin, nameOf(s.asin), s.units, revenue, s.units, 0, 0, null]);
  }
  const lastDay = sales.length ? sales[sales.length - 1].date : '';

  // stock on the newest workbook's day; what is still to come on open purchase orders counts as on its way
  const sellable = new Map<string, number>(), seen = new Set<string>();
  for (const r of newest?.inv ?? []) {
    const asin = text(r.asin).toUpperCase();
    if (!asin) continue;
    seen.add(asin);
    if (!category.has(asin) && text(r.subcategory_code_desc)) category.set(asin, text(r.subcategory_code_desc).replace(/^\d+\s+/, ''));
    if (/^sellable$/i.test(text(r.disposition))) sellable.set(asin, (sellable.get(asin) ?? 0) + num(r.qty));
  }
  const inbound = new Map<string, number>();
  for (const p of pos) inbound.set(p.asin, (inbound.get(p.asin) ?? 0) + p.open);
  const sold = (asin: string, days: number) => sales.filter((s) => s.asin === asin && lastDay && s.date > shift(lastDay, -days)).reduce((t, s) => t + s.units, 0);
  const target = opts.coverTarget ?? 30;
  const all = [...new Set([...seen, ...inbound.keys(), ...sales.map((s) => s.asin)])].sort();
  const products: Row[] = [PRODUCTS_HEAD], inventory: Row[] = [INV_HEAD];
  for (const asin of all) {
    products.push([COCOBLU, asin, asin, nameOf(asin), category.get(asin) ?? '', '', '']);
    const stock = sellable.get(asin) ?? 0, coming = inbound.get(asin) ?? 0, u7 = sold(asin, 7), u30 = sold(asin, 30);
    if (!stock && !coming && !u30) continue;
    const drr = Math.round((u7 / 7) * 100) / 100, cover = drr > 0 ? Math.round(stock / drr) : null;
    const status = stock <= 0 && u30 > 0 ? 'Out of stock' : cover !== null && cover < target ? 'Replenish' : u30 === 0 ? 'No sales in 30 days' : cover !== null && cover > 90 ? 'Slow moving' : 'Healthy';
    const refill = cover !== null && cover < target ? Math.max(0, Math.ceil(drr * target - stock - coming)) : 0;
    inventory.push([COCOBLU, asin, asin, nameOf(asin), '', stock, 0, coming, stock, u7, u30, drr, cover ?? '', status, refill, stock, coming, 0, 0, 0, 0, 0, 0]);
  }
  const replace: Tabs = {};
  if (newest && seen.size) { replace.DB_Products = products; replace.DB_Inventory = inventory; }
  const po = newest ? openPoTab(opts.poHead, pos.filter((p) => p.open > 0)) : null;
  if (po) replace.DB_OpenPO = po;
  return { daily: kam.length > 1 ? { KAM_Upload: kam } : {}, replace, lastDay };
}
