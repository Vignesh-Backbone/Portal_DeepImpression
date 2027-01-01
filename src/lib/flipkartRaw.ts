/**
 * A brand's Flipkart seller reports, as saved to Google Drive each morning, turned into the data tabs of the
 * Marketplace Dashboard page (see marketDashboard.ts). Used for brands with no dashboard engine of their own (Sahyapure).
 *
 *   <Brand>_Flipkart_Sales_<from>-<to>.xlsx   Flipkart's sales (GST) report: one row per sale, return or cancellation
 *   <Brand>_Flipkart_Ads_<day>.csv            the day's ad campaigns: spend, views, clicks, ad units and ad revenue
 *   <Brand>_Flipkart_Inventory_<day>.xls      the listings file: every SKU with its price and stock count
 *
 * Nothing here touches the network or reads files: the caller hands in the rows of each sheet.
 */
import * as XLSX from 'xlsx';
import type { Tabs } from '@/lib/marketDashboard';

export const PORTAL = 'Flipkart';
type Cells = Record<string, unknown>;
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const pad = (v: string | number) => String(v).padStart(2, '0');

export interface RawFile { kind: 'sales' | 'ads' | 'inventory'; from: string; to: string }

/** What a file is and which days it covers, from its name. Null when it is not one of the brand's three reports. */
export function rawFile(prefix: string, name: string): RawFile | null {
  if (!name.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  // a word between the kind and the dates is allowed: Blinkit's stock file is saved as Inventory_SOH_28-Dec-2026
  const m = /^(Sales|Ads|Inventory)_(?:[A-Za-z]+_)*(.+?)(?:\.(?:xlsx?|csv))?$/i.exec(name.slice(prefix.length));
  if (!m) return null;
  const kind = m[1].toLowerCase() as RawFile['kind'];
  // 10-Dec-2026 · 06-07-Dec-2026 · 30-Nov-02-Dec-2026 · Oct-2026 · Oct-Dec-2026
  const one = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(m[2]);
  const sameMonth = /^(\d{1,2})-(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(m[2]);
  const twoMonths = /^(\d{1,2})-([A-Za-z]{3})-(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(m[2]);
  const iso = (d: string, mon: string, y: string) => (MONTHS[mon.toLowerCase()] ? `${y}-${MONTHS[mon.toLowerCase()]}-${pad(d)}` : '');
  // a whole month: Oct-2026
  const month = /^([A-Za-z]{3})-(\d{4})$/.exec(m[2]);
  // several whole months: Oct-Dec-2026 (a range across the new year starts in the year before)
  const months = /^([A-Za-z]{3})-([A-Za-z]{3})-(\d{4})$/.exec(m[2]);
  let from = '', to = '';
  if (months && MONTHS[months[1].toLowerCase()] && MONTHS[months[2].toLowerCase()]) {
    const y = Number(months[3]) - (MONTHS[months[1].toLowerCase()] > MONTHS[months[2].toLowerCase()] ? 1 : 0);
    from = iso('1', months[1], String(y));
    to = iso(String(new Date(Date.UTC(Number(months[3]), Number(MONTHS[months[2].toLowerCase()]), 0)).getUTCDate()), months[2], months[3]);
  } else if (month && MONTHS[month[1].toLowerCase()]) { from = iso('1', month[1], month[2]); to = iso(String(new Date(Date.UTC(Number(month[2]), Number(MONTHS[month[1].toLowerCase()]), 0)).getUTCDate()), month[1], month[2]); }
  else if (one) from = to = iso(one[1], one[2], one[3]);
  else if (sameMonth) { from = iso(sameMonth[1], sameMonth[3], sameMonth[4]); to = iso(sameMonth[2], sameMonth[3], sameMonth[4]); }
  else if (twoMonths) {
    to = iso(twoMonths[3], twoMonths[4], twoMonths[5]);
    // a range across the new year starts in the year before
    const y = Number(twoMonths[5]) - (MONTHS[twoMonths[2].toLowerCase()] > MONTHS[twoMonths[4].toLowerCase()] ? 1 : 0);
    from = iso(twoMonths[1], twoMonths[2], String(y));
  }
  return from && to ? { kind, from, to } : null;
}

/** Set a sheet's size to the cells it really holds, when the size saved in the file is smaller (Flipkart's sales report). */
export function widenToCells(ws: XLSX.WorkSheet): void {
  let r = -1, c = -1;
  for (const k of Object.keys(ws)) {
    if (k.startsWith('!')) continue;
    const a = XLSX.utils.decode_cell(k);
    if (a.r > r) r = a.r;
    if (a.c > c) c = a.c;
  }
  if (r < 0) return;
  const was = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
  if (was && was.e.r >= r && was.e.c >= c) return;
  ws['!ref'] = XLSX.utils.encode_range({ s: was?.s ?? { r: 0, c: 0 }, e: { r: Math.max(r, was?.e.r ?? 0), c: Math.max(c, was?.e.c ?? 0) } });
}

/** A number from a cell: 1,234.50 · "₹ 120" · "< 300.00" (not a figure: 0). */
export function num(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').replace(/[,₹\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : 0;
}

/** The day (YYYY-MM-DD) in a date cell: an Excel day number, 2026-12-04 10:20, 04-12-2026, 04/12/2026 or "Dec 04, 2026". */
export function dayOf(v: unknown): string {
  if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = /^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${MONTHS[m[1].toLowerCase()]}-${pad(m[2])}`;
  m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+'?(\d{2,4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${MONTHS[m[2].toLowerCase()]}-${pad(m[1])}`;
  return '';
}

/** Flipkart writes a SKU as """SKU:Darktoffee20ml""" in the sales report: the SKU alone. */
export const cleanSku = (v: unknown) => String(v ?? '').replace(/"/g, '').replace(/^SKU:/i, '').trim();

const pick = (r: Cells, ...names: string[]): unknown => {
  for (const n of names) if (Object.hasOwn(r, n)) return r[n];
  // a heading that starts the same way ("Final Invoice Amount (Price after discount+Shipping Charges)")
  const k = Object.keys(r).find((h) => names.some((n) => h.toLowerCase().startsWith(n.toLowerCase())));
  return k ? r[k] : undefined;
};

/** One product's figures on one day. */
export interface Day { date: string; sku: string; product: string; units: number; revenue: number; orders: number; ad_spend: number; ad_sales: number; stock_units: number | null }

/** The sales report's rows as one total per day and SKU: sales add, returns and cancellations take away. */
export function salesDays(rows: Cells[]): Day[] {
  const out = new Map<string, Day & { ids: Set<string> }>();
  for (const r of rows) {
    const sku = cleanSku(pick(r, 'SKU')), date = dayOf(pick(r, 'Order Date', 'Order Approval Date', 'Buyer Invoice Date'));
    if (!sku || !date) continue;
    const ev = String(pick(r, 'Event Type') ?? '').toLowerCase();
    const sign = /return cancel/.test(ev) ? 1 : /return|cancel/.test(ev) ? -1 : 1;
    const k = `${date}|${sku}`;
    const d = out.get(k) ?? { date, sku, product: String(pick(r, 'Product Title/Description', 'Product Title') ?? sku), units: 0, revenue: 0, orders: 0, ad_spend: 0, ad_sales: 0, stock_units: null, ids: new Set<string>() };
    d.units += sign * Math.abs(num(pick(r, 'Item Quantity', 'Quantity')));
    d.revenue += sign * Math.abs(num(pick(r, 'Final Invoice Amount', 'Price after discount')));
    if (sign > 0 && !/return/.test(ev)) { const id = String(pick(r, 'Order ID') ?? ''); if (id) d.ids.add(id); }
    out.set(k, d);
  }
  return [...out.values()].map(({ ids, ...d }) => ({ ...d, orders: ids.size, revenue: Math.round(d.revenue * 100) / 100 }));
}

/** Each order line's sale, return or cancellation once: a later copy (from a newer file) replaces an earlier one. */
export function uniqueEvents(rows: Cells[]): Cells[] {
  const out = new Map<string, Cells>();
  rows.forEach((r, i) => {
    // one order line can be invoiced more than once, and Excel rounds its long id: the invoice number tells them apart
    const item = String(pick(r, 'Order Item ID') ?? '').replace(/"/g, '').trim(), invoice = String(pick(r, 'Buyer Invoice ID') ?? '').trim();
    const key = item || invoice ? `${item}|${invoice}|${String(pick(r, 'Event Type') ?? '')}|${String(pick(r, 'Event Sub Type') ?? '')}` : `#${i}`;
    out.delete(key);
    out.set(key, r);
  });
  return [...out.values()];
}

/** The day's ad campaigns, each as its own line ("Ads · <campaign>"): Flipkart does not split them by product. */
export function adsDays(day: string, rows: Cells[]): { days: Day[]; total: [string, string, number, number, number, number, number] | null } {
  const by = new Map<string, Day>();
  let views = 0, clicks = 0, spend = 0, sales = 0, units = 0;
  for (const r of rows) {
    const name = String(pick(r, 'Campaign Name') ?? '').trim();
    if (!name) continue;
    const sp = num(pick(r, 'Ad spends', 'Ad Spend')), rev = num(pick(r, 'Total Revenue')), u = num(pick(r, 'Total Units sold', 'Units sold'));
    views += num(pick(r, 'Views', 'Impressions')); clicks += num(pick(r, 'Clicks')); spend += sp; sales += rev; units += u;
    const sku = `Ads · ${name}`;
    const d = by.get(sku) ?? { date: day, sku, product: `Flipkart ads: ${name}`, units: 0, revenue: 0, orders: 0, ad_spend: 0, ad_sales: 0, stock_units: null };
    d.ad_spend += sp; d.ad_sales += rev;
    by.set(sku, d);
  }
  return { days: [...by.values()], total: by.size ? [day, 'Flipkart PLA', views, clicks, Math.round(spend * 100) / 100, Math.round(sales * 100) / 100, units] : null };
}

export interface Listing { sku: string; fsn: string; product: string; category: string; price: number; stock: number; active: boolean; byFlipkart: boolean }

/** The listings file: its first row names the columns, the second explains them, products follow. */
export function listings(rows: Cells[]): Listing[] {
  return rows.map((r) => ({
    sku: cleanSku(pick(r, 'Seller SKU Id', 'SKU')),
    fsn: String(pick(r, 'Flipkart Serial Number', 'FSN') ?? ''),
    product: String(pick(r, 'Product Title') ?? ''),
    category: String(pick(r, 'Sub-category') ?? ''),
    price: num(pick(r, 'Your Selling Price', 'Selling Price')),
    stock: num(pick(r, 'System Stock count', 'Your Stock Count')),
    active: String(pick(r, 'Listing Status') ?? '').toUpperCase() === 'ACTIVE',
    byFlipkart: /flipkart|fbf/i.test(String(pick(r, 'Fulfillment By') ?? '')),
  })).filter((l) => l.sku && !/your identifier/i.test(l.sku));
}

export const KAM_HEAD = ['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'];
export const ADS_HEAD = ['date', 'ad_type', 'impressions', 'clicks', 'spend', 'ad_sales', 'orders'];
export const INV_HEAD = ['portal', 'sku', 'asin', 'product', 'price', 'fba_stock', 'own_stock', 'inbound', 'total_stock', 'units_7d', 'units_30d', 'drr_7d', 'days_cover', 'status', 'refill_qty', 'available', 'inbound_qty', 'in_transit', 'awd', 'booked', 'receiving', 'fc_transfer', 'self_ship'];
export const PRODUCTS_HEAD = ['portal', 'sku', 'asin', 'product', 'category', 'cogs', 'category_source'];

export interface Parsed { sales: { file: RawFile; rows: Cells[] }[]; ads: { file: RawFile; rows: Cells[] }[]; inventory: { file: RawFile; rows: Cells[] } | null }

const shift = (d: string, by: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + by * 864e5).toISOString().slice(0, 10);

/**
 * The dashboard tabs from the brand's reports. `daily` is laid over the page like a daily file (by day and portal);
 * `replace` holds the stock and product lists, which are taken whole from the newest listings file.
 */
export function flipkartTabs(p: Parsed, coverTarget = 20): { daily: Tabs; replace: Tabs; /** each SKU's stock, run rate and cover (not sent to the page) */ stock: unknown[][] } {
  const days = new Map<string, Day>();
  const add = (d: Day) => {
    const k = `${d.date}|${d.sku}`, o = days.get(k);
    if (!o) { days.set(k, { ...d }); return; }
    o.units += d.units; o.revenue += d.revenue; o.orders += d.orders; o.ad_spend += d.ad_spend; o.ad_sales += d.ad_sales;
    if (d.stock_units != null) o.stock_units = d.stock_units;
  };
  // The files overlap (01-02 Dec, 02-03 Dec…) and each repeats the returns it holds for older orders: every order
  // line's sale, return or cancellation is counted once, from the newest file that has it.
  salesDays(uniqueEvents([...p.sales].sort((a, b) => a.file.to.localeCompare(b.file.to)).flatMap((f) => f.rows))).forEach(add);
  const adsRows: unknown[][] = [];
  const adsByDay = new Map<string, Cells[]>();
  for (const f of p.ads) adsByDay.set(f.file.to, f.rows); // one file a day: the latest saved wins
  for (const [day, rows] of [...adsByDay].sort()) {
    const a = adsDays(day, rows);
    a.days.forEach(add);
    if (a.total) adsRows.push(a.total);
  }
  const list = p.inventory ? listings(p.inventory.rows) : [];
  if (p.inventory) for (const l of list) add({ date: p.inventory.file.to, sku: l.sku, product: l.product, units: 0, revenue: 0, orders: 0, ad_spend: 0, ad_sales: 0, stock_units: l.stock });

  const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || a.sku.localeCompare(b.sku));
  const named = new Map(list.map((l) => [l.sku, l.product]));
  const kam = rows.map((d) => [d.date, PORTAL, d.sku, named.get(d.sku) || d.product, d.units, Math.round(d.revenue * 100) / 100, d.orders, Math.round(d.ad_spend * 100) / 100, Math.round(d.ad_sales * 100) / 100, d.stock_units]);

  const last = rows.reduce((m, d) => (d.date > m ? d.date : m), '');
  const sold = (sku: string, days: number) => rows.filter((d) => d.sku === sku && last && d.date > shift(last, -days)).reduce((s, d) => s + d.units, 0);
  const inv = list.map((l) => {
    const u7 = sold(l.sku, 7), u30 = sold(l.sku, 30), drr = Math.round((u7 / 7) * 100) / 100, cover = drr > 0 ? Math.round(l.stock / drr) : null;
    const status = l.stock <= 0 ? (u30 > 0 ? 'Out of stock' : 'No sales in 30 days') : u30 === 0 ? 'No sales in 30 days' : cover != null && cover < coverTarget ? 'Replenish' : 'Healthy';
    const refill = cover != null && cover < coverTarget ? Math.max(0, Math.round(drr * 30 - l.stock)) : 0;
    return [PORTAL, l.sku, l.fsn, l.product, l.price, l.byFlipkart ? l.stock : 0, l.byFlipkart ? 0 : l.stock, 0, l.stock, u7, u30, drr, cover, status, refill, l.stock, 0, 0, null, 0, 0, 0, l.byFlipkart ? 0 : l.stock];
  });
  const products = list.map((l) => [PORTAL, l.sku, l.fsn, l.product, l.category || 'Other', null, 'flipkart_listing']);

  const daily: Tabs = {};
  if (kam.length) daily.KAM_Upload = [KAM_HEAD, ...kam];
  if (adsRows.length) daily.DB_AdsDaily = [ADS_HEAD, ...adsRows];
  const replace: Tabs = {};
  // the page counts a non-Amazon platform's stock from the upload rows (stock_units), so DB_Inventory stays for Amazon
  if (list.length) replace.DB_Products = [PRODUCTS_HEAD, ...products];
  return { daily, replace, stock: list.length ? [INV_HEAD, ...inv] : [] };
}
