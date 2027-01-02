/**
 * A brand's Blinkit reports, as saved to Google Drive each day, turned into the data tabs of the Marketplace
 * Dashboard page (see marketDashboard.ts). Used for brands with no dashboard engine of their own (Shrikrishna Sweets).
 *
 *   <Brand>_Blinkit_Sales_01-21-Dec-2026.csv     sales per product, city and day; month to date or a single day
 *   <Brand>_Blinkit_Inventory_22-Dec-2026.csv    stock per product and feeder warehouse on that day
 *   <Brand>_Blinkit_Ads_28-Sep-27-Dec-2026.xlsx  ads per campaign and day, one sheet per ad type (product listing,
 *                                                product recommendation, masthead)
 *
 * In the sales file `mrp` is the value of the line (units x MRP), not the price of one unit. File names are read by
 * rawFile in flipkartRaw.ts. Nothing here touches the network: the caller hands in the rows of each sheet.
 */
import type { Tabs } from '@/lib/marketDashboard';
import { ADS_HEAD, KAM_HEAD, PRODUCTS_HEAD, dayOf, num, type RawFile } from '@/lib/flipkartRaw';
import { STOCK_GRID_JS } from '@/lib/stockGridJs';

export const BLINKIT = 'Blinkit';
type Cells = Record<string, unknown>;
export interface BlinkitFile { file: RawFile; rows: Cells[] }
/** `sales` in the order they were saved. */
export interface BlinkitAdsFile { file: RawFile; /** each sheet as rows of cells, headings included: the sheet's name is the ad type */ sheets: { name: string; rows: unknown[][] }[] }
export interface BlinkitParsed { sales: BlinkitFile[]; inventory: BlinkitFile | null; ads?: BlinkitAdsFile[] }

export const CITY_HEAD = ['date', 'portal', 'sku', 'city', 'units', 'revenue', 'mrp'];
/** sold30: the units sold from that location in the last 30 days, where the files say (null when they do not). */
export const FEEDER_HEAD = ['date', 'portal', 'sku', 'product', 'warehouse', 'backend', 'frontend', 'sold30'];
/** Added by withStockAge: the day the product last reached the warehouse (GRN), and its shelf life in days. */
export const AGE_HEAD = ['received', 'shelf_days'];

const feeder = (v: unknown) => String(v ?? '').trim().replace(/\s*-\s*Feeder Warehouse$/i, '');
/** One product in one feeder warehouse, however the warehouse is written ("Chennai C5 - Feeder Warehouse", "chennai c5"). */
export const stockKey = (sku: unknown, warehouse: unknown): string => { const a = String(sku ?? '').trim().replace(/\.0+$/, ''), b = feeder(warehouse).toLowerCase(); return a && b ? `${a}|${b}` : ''; };

/**
 * Days from the GRN date to the expiry, for products whose figure Vineeth has given: it stands until the brand's
 * shelf-life file on Drive names the product. Fresh Mysurpa (Shrikrishna Sweets): 12 days of shelf life, 11 of them
 * left at the GRN (Vineeth, 1 Jan 2027).
 */
export const GRN_TO_EXPIRY: ReadonlyMap<string, number> = new Map([['10352043', 11]]);

/**
 * The shelf-life file the team keeps beside the reports (<Brand>_Blinkit_Shelf_Life.csv): a line per product with its
 * Blinkit item id and the shelf life in days. Lines without a whole number of days above zero are left out. The days
 * are counted from the GRN date: a column named for the GRN (`days_from_grn`) is used when the file has one, as a
 * product has usually lost a day or more of its shelf life by the time it is received.
 */
export function shelfLife(rows: Record<string, unknown>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const cell = (re: RegExp) => { const k = Object.keys(r).find((h) => re.test(h.trim())); return k ? r[k] : null; };
    const sku = String(cell(/^item[_ ]?id$/i) ?? cell(/^sku$/i) ?? '').trim().replace(/\.0+$/, ''), days = Number(String(cell(/grn/i) ?? cell(/shelf/i) ?? '').replace(/[^0-9.]/g, ''));
    if (sku && Number.isFinite(days) && days >= 1 && days <= 3650) out.set(sku, Math.round(days));
  }
  return out;
}

/** The stock lines with the day each was last received and the product's shelf life, where known. */
export function withStockAge(tabs: Tabs, received: Map<string, string>, shelf: Map<string, number>): Tabs {
  const t = tabs.DB_FeederStock;
  if (!t?.length || (!received.size && !shelf.size)) return tabs;
  const [head, ...rows] = t, at = (h: string) => head.indexOf(h);
  return { ...tabs, DB_FeederStock: [[...head, ...AGE_HEAD], ...rows.map((r) => [...r, received.get(stockKey(r[at('sku')], r[at('warehouse')])) ?? null, shelf.get(String(r[at('sku')])) ?? null])] };
}

/**
 * Blinkit's order export (HAMMER): a line per order and product, some 130,000 a month, with headings "Order Id",
 * "Order Date", "Item Id", "Customer City", "Quantity", "Total Gross Bill Amount". Is this file one? Its first line says.
 */
export const isOrderExport = (firstLine: string) => /(^|,)"?Order Id"?,/i.test(firstLine) && /Total Gross Bill Amount/i.test(firstLine);

/** One line of a CSV as its cells: quoted cells may hold commas, and a doubled quote is a quote. */
function cellsOf(line: string): string[] {
  if (!line.includes('"')) return line.split(',');
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/**
 * The order export summed to a line per day, product and city, in the cells the sales report has, so the rest of
 * this file reads it the same way. The value of a line is what the customers were billed ("Total Gross Bill Amount",
 * the selling price with tax), not the MRP, unless `basis` asks for the MRP value. Only delivered orders count. The `keep` cities with the most sales keep
 * their name; the rest become "Other cities", so a brand sold in two hundred cities does not weigh the page down.
 */
export function orderExportRows(csv: string, keep = 30, basis: 'billed' | 'mrp' = 'billed'): Cells[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = cellsOf(lines[0] ?? '').map((h) => h.trim().toLowerCase()), at = (name: string) => head.indexOf(name);
  const c = { date: at('order date'), sku: at('item id'), name: at('product name'), cat: at('business category'), city: at('customer city'), status: at('order status'), qty: at('quantity'), value: at('total gross bill amount'), mrp: at('mrp (rs)') };
  // at MRP (the unit MRP times the units) when the page needs every platform on one basis; a file without the MRP stays as billed
  const atMrp = basis === 'mrp' && c.mrp >= 0;
  if (c.date < 0 || c.sku < 0 || c.qty < 0 || c.value < 0) return [];
  const sums = new Map<string, { date: string; sku: string; name: string; cat: string; city: string; units: number; value: number; mrpv: number }>(), byCity = new Map<string, number>();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const r = cellsOf(line), date = (r[c.date] ?? '').trim().slice(0, 10), sku = (r[c.sku] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !sku) continue;
    if (c.status >= 0 && r[c.status] && !/^delivered$/i.test(r[c.status].trim())) continue;
    const units = Number(r[c.qty]) || 0, mrpv = c.mrp >= 0 ? (Number(r[c.mrp]) || 0) * units : 0, value = atMrp ? mrpv : Number(r[c.value]) || 0, city = (c.city >= 0 ? r[c.city] ?? '' : '').trim() || 'Not stated';
    const k = `${date}|${sku}|${city}`, s = sums.get(k) ?? { date, sku, name: c.name >= 0 ? (r[c.name] ?? '').trim() : '', cat: c.cat >= 0 ? (r[c.cat] ?? '').trim() : '', city, units: 0, value: 0, mrpv: 0 };
    s.units += units; s.value += value; s.mrpv += mrpv;
    sums.set(k, s);
    byCity.set(city, (byCity.get(city) ?? 0) + value);
  }
  const named = new Set([...byCity].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([city]) => city));
  const out = new Map<string, Cells>();
  for (const s of sums.values()) {
    const city = named.has(s.city) ? s.city : OTHER_CITIES, k = `${s.date}|${s.sku}|${city}`;
    const o = out.get(k) ?? { date: s.date, item_id: s.sku, item_name: s.name, category: s.cat, city_name: city, qty_sold: 0, mrp: 0, mrp_value: 0 };
    o.qty_sold = (o.qty_sold as number) + s.units; o.mrp = Math.round(((o.mrp as number) + s.value) * 100) / 100; o.mrp_value = Math.round(((o.mrp_value as number) + s.mrpv) * 100) / 100;
    out.set(k, o);
  }
  return [...out.values()];
}
export const OTHER_CITIES = 'Other cities';

export const ZEPTO = 'Zepto';
const headOf = (rows: Record<string, unknown>[]) => Object.keys(rows[0] ?? {}).map((h) => h.trim().toLowerCase());
/** Zepto's sales report: a line per day, product and city, with the units and their value at MRP ("Gross Merchandise Value"). */
export const isZeptoSales = (rows: Record<string, unknown>[]) => { const h = headOf(rows); return h.includes('sku number') && h.includes('gross merchandise value') && h.includes('city'); };
/** Zepto's stock report: a line per city and product, with the units there. */
export const isZeptoStock = (rows: Record<string, unknown>[]) => { const h = headOf(rows); return h.includes('sku code') && h.includes('units') && h.includes('city') && !h.includes('gross merchandise value'); };
const lower = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase(), v]));
/** "TIRUPPUR" and "Tiruppur" are one city */
const cityName = (v: unknown) => text(v).toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase()) || 'Not stated';
/** Zepto adds the pack to the name ("... Green 1.0 PIECE") */
const zeptoName = (v: unknown) => text(v).replace(/\s+\d+(?:\.\d+)?\s*(?:PIECE|PIECES|PC|PCS|UNIT|UNITS)$/i, '');
/** The product's id on the page: its EAN (short, and the same on every platform); Zepto's own long code when it has none. */
const zeptoId = (ean: unknown, code: unknown) => id(ean).replace(/\D/g, '') || text(code);

/**
 * The brand's invoice price to the platform per product, from the list the team keeps beside the reports
 * (<prefix>Invoice_Price: a column with the EAN or the platform's SKU code, and one headed "Invoice price").
 * A line with no price is left out. Keyed by EAN (digits) and by SKU code.
 */
export function invoicePrices(rows: Record<string, unknown>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const raw of rows) {
    const r = lower(raw), col = Object.keys(r).find((k) => /invoice/.test(k) && /price|rate|value|amount/.test(k)) ?? Object.keys(r).find((k) => /invoice/.test(k));
    const price = col ? Number(String(r[col] ?? '').replace(/[₹,\s]|rs\.?/gi, '')) : NaN;
    if (!(price > 0)) continue;
    const ean = id(r.ean).replace(/\D/g, ''), code = text(r['sku code'] ?? r['sku number'] ?? r.sku);
    if (ean) out.set(ean, price);
    if (code) out.set(code, price);
  }
  return out;
}
/** Of the products sold in these Zepto sales rows, how many have no invoice price in the list. */
export function zeptoUnpriced(rows: Record<string, unknown>[], prices: Map<string, number>): number {
  const sold = new Map<string, boolean>();
  for (const raw of rows) { const r = lower(raw), sku = zeptoId(r.ean, r['sku number']); if (sku && num(r['sales (qty) - units']) > 0) sold.set(sku, prices.has(sku) || prices.has(text(r['sku number']))); }
  return [...sold.values()].filter((has) => !has).length;
}

/**
 * Zepto's sales report in the cells the Blinkit sales report has, so the rest of this file reads it the same way.
 * The report gives the value at MRP alone. With the brand's invoice prices, the sales value is the units sold at
 * the invoice price (what the brand billed Zepto for them: Vineeth, 1 Jan 2027), and a product with no price in the
 * list counts as nothing; without a list it is the MRP value. The MRP value is kept beside it either way.
 * The `keep` cities with the most sales keep their name.
 */
export function zeptoSalesRows(rows: Record<string, unknown>[], keep = 30, prices?: Map<string, number>): Cells[] {
  const priced = !!prices?.size;
  const sums: { date: string; sku: string; name: string; cat: string; city: string; units: number; value: number; mrpv: number }[] = [], byCity = new Map<string, number>();
  for (const raw of rows) {
    const r = lower(raw), date = dayOf(r.date), sku = zeptoId(r.ean, r['sku number']);
    if (!date || !sku) continue;
    const units = num(r['sales (qty) - units']), mrpv = num(r['gross merchandise value']), city = cityName(r.city);
    const value = priced ? units * (prices!.get(sku) ?? prices!.get(text(r['sku number'])) ?? 0) : mrpv;
    sums.push({ date, sku, name: zeptoName(r['sku name']), cat: text(r['sku sub category']) || text(r['sku category']), city, units, value, mrpv });
    byCity.set(city, (byCity.get(city) ?? 0) + value);
  }
  const named = new Set([...byCity].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([city]) => city));
  const out = new Map<string, Cells>();
  for (const s of sums) {
    // a smaller city is shown with the others, and keeps its own name beside that (`place`) for the stock by city
    const city = named.has(s.city) ? s.city : OTHER_CITIES, k = `${s.date}|${s.sku}|${s.city}`;
    const o = out.get(k) ?? { date: s.date, item_id: s.sku, item_name: s.name, category: s.cat, city_name: city, qty_sold: 0, mrp: 0, mrp_value: 0, ...(city === s.city ? {} : { place: s.city }) };
    o.qty_sold = (o.qty_sold as number) + s.units; o.mrp = Math.round(((o.mrp as number) + s.value) * 100) / 100; o.mrp_value = Math.round(((o.mrp_value as number) + s.mrpv) * 100) / 100;
    out.set(k, o);
  }
  return [...out.values()];
}

/** Zepto's stock report in the cells the Blinkit stock report has: the city stands for the warehouse, and every unit is counted as in the stores (the report does not split them). */
export function zeptoStockRows(rows: Record<string, unknown>[]): Cells[] {
  const out = new Map<string, Cells>();
  for (const raw of rows) {
    const r = lower(raw), sku = zeptoId(r.ean, r['sku code']);
    if (!sku) continue;
    const city = cityName(r.city), k = `${sku}|${city}`;
    const o = out.get(k) ?? { item_id: sku, item_name: zeptoName(r['sku name']), backend_facility_name: city, backend_inv_qty: 0, frontend_inv_qty: 0, created_at: null, by_city: true };
    o.frontend_inv_qty = (o.frontend_inv_qty as number) + num(r.units);
    out.set(k, o);
  }
  return [...out.values()];
}

/** Two platforms' tabs as one: the same headings, one platform's rows after the other's. */
export function joinTabs(a: Tabs, b: Tabs): Tabs {
  const out: Tabs = { ...a };
  for (const [name, rows] of Object.entries(b)) out[name] = out[name]?.length ? [...out[name], ...rows.slice(1)] : rows;
  return out;
}

/**
 * Blinkit's "Stock On Hand" workbook (HAMMER): a title line, a line of groups, then the headings, a line per product
 * and warehouse. Given as rows of cells, it comes back in the cells the stock report has: what is sellable in the
 * warehouse or on its way to the dark stores is the feeder warehouse's, what is in the dark stores is the front's.
 * Empty when the rows are not that workbook.
 */
export function stockOnHandRows(rows: unknown[][]): Cells[] {
  const at = rows.findIndex((r) => Array.isArray(r) && r.some((c) => /^item id$/i.test(text(c))) && r.some((c) => /^warehouse facility name$/i.test(text(c))));
  if (at < 0) return [];
  const head = rows[at].map((c) => text(c).toLowerCase()), col = (n: string) => head.indexOf(n);
  const c = { sku: col('item id'), name: col('item name'), wh: col('warehouse facility name'), back: col('warehouse'), mid: col('in-between'), front: col('darkstore'), sold: col('last 30 days') };
  const made = /generated at (\d{4}-\d{2}-\d{2})/i.exec(text(rows[0]?.[0]))?.[1] ?? null;
  return rows.slice(at + 1).filter((r) => Array.isArray(r) && id(r[c.sku])).map((r) => ({ item_id: id(r[c.sku]), item_name: text(r[c.name]), backend_facility_name: text(r[c.wh]),
    backend_inv_qty: num(r[c.back]) + (c.mid >= 0 ? num(r[c.mid]) : 0), frontend_inv_qty: c.front >= 0 ? num(r[c.front]) : 0, created_at: made, ...(c.sold >= 0 ? { sold_30d: num(r[c.sold]) } : {}) }));
}

const id = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '');
const text = (v: unknown) => String(v ?? '').trim();
const money = (v: number) => Math.round(v * 100) / 100;

interface Sale { date: string; sku: string; product: string; category: string; city: string; units: number; value: number; /** the same units at MRP, where the file gives it (shown beside the sales value) */ mrpValue: number; /** the city itself, where `city` groups the smaller ones */ place: string }

/**
 * Every sale once. The files overlap (each is month to date), so a day is taken whole from the file that runs
 * furthest, and between two that end on the same day, from the one saved last. A file with no rows changes nothing.
 */
export function blinkitSales(files: BlinkitFile[]): Sale[] {
  const byDay = new Map<string, Sale[]>();
  const ordered = files.map((f, i) => ({ f, i })).sort((a, b) => a.f.file.to.localeCompare(b.f.file.to) || a.i - b.i);
  for (const { f } of ordered) {
    const mine = new Map<string, Sale[]>();
    for (const r of f.rows) {
      const date = dayOf(r.date), sku = id(r.item_id);
      if (!date || !sku) continue;
      const s = { date, sku, product: text(r.item_name) || sku, category: text(r.category) || 'Other', city: text(r.city_name) || 'Not stated', place: text(r.place) || text(r.city_name), units: num(r.qty_sold), value: num(r.mrp), mrpValue: num(r.mrp_value) };
      mine.set(date, [...(mine.get(date) ?? []), s]);
    }
    if (!mine.size) continue;
    for (const d of [...byDay.keys()]) if (d >= f.file.from && d <= f.file.to) byDay.delete(d);
    for (const [d, rows] of mine) byDay.set(d, rows);
  }
  return [...byDay.keys()].sort().flatMap((d) => byDay.get(d)!);
}

/**
 * Zepto's ads report ("Brand metrics": Date, BrandID, BrandName, Spends) gives only what the brand spent each day: no
 * campaigns, views, clicks or sales. Its sheets come back as one "campaign" per day, so the rest of this file reads
 * them like Blinkit's. Zepto's wallet statement ("Transaction logs") and any other sheet is left out.
 */
export function zeptoAdsSheets(sheets: { name: string; rows: unknown[][] }[]): { name: string; rows: unknown[][] }[] {
  const out: unknown[][] = [['Date', 'Campaign Name', 'Spend']];
  for (const sh of sheets) {
    const at = sh.rows.findIndex((r) => Array.isArray(r) && r.some((c) => /^spends?$/i.test(text(c))) && r.some((c) => /^date$/i.test(text(c))));
    if (at < 0) continue;
    const head = sh.rows[at].map((c) => text(c).toLowerCase()), d = head.indexOf('date'), s = head.findIndex((h) => /^spends?$/.test(h));
    for (const r of sh.rows.slice(at + 1)) if (Array.isArray(r) && dayOf(r[d]) && num(r[s]) > 0) out.push([r[d], 'All campaigns', num(r[s])]);
  }
  return out.length > 1 ? [{ name: 'ads', rows: out }] : [];
}

interface Ad { date: string; type: string; campaign: string; views: number; clicks: number; spend: number; sales: number; units: number }
const adType = (sheet: string, portal: string = BLINKIT) => `${portal} ${sheet.replace(/_/g, ' ').trim().toLowerCase()}`;

/**
 * Every ad line once. Blinkit does not split a campaign's spend by product, so a line is a campaign on a day. Spend is
 * "Estimated Budget Consumed"; sales are direct plus indirect. Files overlap like the sales files, so a day is taken
 * whole from the file that runs furthest. A sheet is read from the row that names its columns.
 */
export function blinkitAds(files: BlinkitAdsFile[], portal: string = BLINKIT): Ad[] {
  const byDay = new Map<string, Ad[]>();
  const ordered = files.map((f, i) => ({ f, i })).sort((a, b) => a.f.file.to.localeCompare(b.f.file.to) || a.i - b.i);
  for (const { f } of ordered) {
    const mine = new Map<string, Ad[]>();
    for (const sh of f.sheets) {
      const at = sh.rows.findIndex((r) => Array.isArray(r) && r.some((c) => /^campaign name$/i.test(text(c))));
      if (at < 0) continue;
      const head = sh.rows[at].map((c) => text(c).toLowerCase()), col = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
      const c = { date: col('date'), name: col('campaign name'), views: col('impressions'), clicks: col('unique clicks', 'clicks'), spend: col('estimated budget consumed', 'budget consumed', 'spend'),
        ds: col('direct sales'), is: col('indirect sales'), dq: col('direct quantities sold'), iq: col('indirect quantities sold') };
      const cell = (r: unknown[], i: number) => (i >= 0 ? num(r[i]) : 0);
      for (const r of sh.rows.slice(at + 1)) {
        const date = dayOf(r?.[c.date]), campaign = text(r?.[c.name]);
        if (!date || !campaign) continue;
        mine.set(date, [...(mine.get(date) ?? []), { date, type: adType(sh.name, portal), campaign, views: cell(r, c.views), clicks: cell(r, c.clicks), spend: cell(r, c.spend), sales: cell(r, c.ds) + cell(r, c.is), units: cell(r, c.dq) + cell(r, c.iq) }]);
      }
    }
    if (!mine.size) continue;
    for (const d of [...byDay.keys()]) if (d >= f.file.from && d <= f.file.to) byDay.delete(d);
    for (const [d, rows] of mine) byDay.set(d, rows);
  }
  return [...byDay.keys()].sort().flatMap((d) => byDay.get(d)!);
}

/**
 * `daily` is laid over the page like a daily file; `replace` holds the product list and the city and warehouse
 * figures, which are taken whole. Stock (backend + frontend, all feeder warehouses) is put on the last day with
 * sales, so a stock file that is a day ahead of the sales file does not add an empty day to the page.
 */
export function blinkitTabs(p: BlinkitParsed, portal: string = BLINKIT): { daily: Tabs; replace: Tabs } {
  const sales = blinkitSales(p.sales);
  const lines = new Map<string, { date: string; sku: string; product: string; units: number; value: number; stock: number | null }>();
  const cities = new Map<string, unknown[]>(), products = new Map<string, { product: string; category: string }>();
  for (const s of sales) {
    const k = `${s.date}|${s.sku}`, l = lines.get(k) ?? { date: s.date, sku: s.sku, product: s.product, units: 0, value: 0, stock: null };
    l.units += s.units; l.value += s.value;
    lines.set(k, l);
    const ck = `${k}|${s.city}`, c = cities.get(ck) ?? [s.date, portal, s.sku, s.city, 0, 0, 0];
    c[4] = (c[4] as number) + s.units; c[5] = money((c[5] as number) + s.value); c[6] = money((c[6] as number) + s.mrpValue);
    cities.set(ck, c);
    products.set(s.sku, { product: s.product, category: s.category });
  }

  const on = sales.at(-1)?.date ?? p.inventory?.file.to ?? '';
  const since = /^\d{4}-\d{2}-\d{2}$/.test(on) ? new Date(Date.parse(`${on}T00:00:00Z`) - 29 * 864e5).toISOString().slice(0, 10) : '';
  const soldIn = new Map<string, number>();
  for (const s of sales) if (s.date >= since) { const k = `${s.sku}|${s.place.toLowerCase()}`; soldIn.set(k, (soldIn.get(k) ?? 0) + s.units); }
  const feeders: unknown[][] = [], stock = new Map<string, number>();
  for (const r of p.inventory?.rows ?? []) {
    const sku = id(r.item_id);
    if (!sku) continue;
    const back = num(r.backend_inv_qty), front = num(r.frontend_inv_qty), name = text(r.item_name) || sku;
    stock.set(sku, (stock.get(sku) ?? 0) + back + front);
    if (!products.has(sku)) products.set(sku, { product: name, category: 'Other' });
    const where = feeder(r.backend_facility_name) || 'Not stated';
    // what sold there in 30 days: the stock file's own figure, or for a file kept by city, that city's sales
    const sold = r.sold_30d != null ? num(r.sold_30d) : r.by_city && sales.length ? soldIn.get(`${sku}|${where.toLowerCase()}`) ?? 0 : null;
    feeders.push([dayOf(r.created_at) || p.inventory!.file.to, portal, sku, name, where, back, front, sold]);
  }
  for (const [sku, units] of stock) {
    const k = `${on}|${sku}`, l = lines.get(k) ?? { date: on, sku, product: products.get(sku)!.product, units: 0, value: 0, stock: null };
    l.stock = units;
    lines.set(k, l);
  }

  // ads: a line per campaign and day beside the products ("Ads · <campaign>"), and the day's totals per ad type
  const camps = new Map<string, { date: string; sku: string; product: string; spend: number; sales: number }>(), types = new Map<string, Ad>();
  for (const a of blinkitAds(p.ads ?? [], portal)) {
    const sku = `Ads · ${a.campaign}`, k = `${a.date}|${sku}`, c = camps.get(k) ?? { date: a.date, sku, product: `${portal} ads: ${a.campaign}`, spend: 0, sales: 0 };
    c.spend += a.spend; c.sales += a.sales;
    camps.set(k, c);
    const tk = `${a.date}|${a.type}`, t = types.get(tk) ?? { ...a, views: 0, clicks: 0, spend: 0, sales: 0, units: 0 };
    t.views += a.views; t.clicks += a.clicks; t.spend += a.spend; t.sales += a.sales; t.units += a.units;
    types.set(tk, t);
  }

  const kam = [...[...lines.values()].map((l) => [l.date, portal, l.sku, l.product, l.units, money(l.value), 0, 0, 0, l.stock] as (string | number | null)[]),
    ...[...camps.values()].map((c) => [c.date, portal, c.sku, c.product, 0, 0, 0, money(c.spend), money(c.sales), null] as (string | number | null)[])]
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2])));
  const daily: Tabs = {}, replace: Tabs = {};
  if (kam.length) {
    daily.KAM_Upload = [KAM_HEAD, ...kam];
    replace.DB_Products = [PRODUCTS_HEAD, ...[...products].map(([sku, v]) => [portal, sku, '', v.product, v.category, null, `${portal.toLowerCase()}_report`])];
  }
  if (types.size) daily.DB_AdsDaily = [ADS_HEAD, ...[...types.values()].sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type)).map((t) => [t.date, t.type, t.views, t.clicks, money(t.spend), money(t.sales), t.units])];
  if (cities.size) replace.DB_CityDaily = [CITY_HEAD, ...cities.values()];
  if (feeders.length) replace.DB_FeederStock = [FEEDER_HEAD, ...feeders];
  return { daily, replace };
}

/**
 * The page with two more tables on its first screen, "Sales by city" and "Stock by product and location" (a line per product with the
 * warehouses it is live in: Vineeth, 31 Dec 2026). They follow the page's filters: platform, category, product and search; sales by city the dates too. The page comes back
 * unchanged when it has no such figures.
 */
export function withQuickCommerce(html: string, tabs: Tabs, valueLabel = 'Sales (MRP)', note = ''): string {
  if (!tabs.DB_CityDaily && !tabs.DB_FeederStock) return html;
  const script = `<script>(function(){
if(typeof SNAPSHOT==='undefined'||typeof table!=='function'||typeof render!=='function')return;
var T=SNAPSHOT.tabs||{};
function objs(t){if(!t||!t.length)return[];return t.slice(1).map(function(r){var o={};t[0].forEach(function(h,i){o[h]=r[i];});return o;});}
var city=objs(T.DB_CityDaily),feed=objs(T.DB_FeederStock),NOTE=${JSON.stringify(note).replace(/</g, '\\u003c')};
${STOCK_GRID_JS}
function card(id,title,csvId,wide){return '<div class="card c6"'+(wide?' style="grid-column:1/-1"':'')+'><div class="chead"><div><h3>'+title+'</h3><div class="hint" id="'+id+'Hint"></div></div><button class="btn" id="'+csvId+'">Download CSV</button></div><div class="tw"><table id="'+id+'"></table></div></div>';}
var g=document.createElement('div');g.className='grid';g.id='qcGrid';g.style.marginTop='12px';
var hasMrp=city.some(function(r){return n(r.mrp)>0;});
g.innerHTML=(city.length?card('tCity','Sales by city','csvCity'):'')+(hasMrp?card('tVal','Sales value and MRP value by product','csvVal'):'')+(feed.length?stockCard():'');
var inv=document.getElementById('s-inv');if(!inv)return;
g.dataset.page='sales';if(inv.classList.contains('pg-off'))g.classList.add('pg-off');
inv.parentElement.insertBefore(g,inv);
function ok(r){var k=keyOf(r.portal,String(r.sku)),p=RAW.P.get(k);return prodOk({portal:r.portal,key:k,sku:String(r.sku),category:p?p.category:UNCAT,brand:p?p.brand:'',product:p?p.product:'',asin:''});}
function draw(){if(!RAW)return;var b=(META.brand||'brand').replace(/\\s+/g,'_');
 if(city.length){var by={},bp={},u=0,v=0,mv=0;city.filter(function(r){return inRange(r)&&ok(r);}).forEach(function(r){var c=by[r.city]||(by[r.city]={city:r.city,units:0,revenue:0,mrp:0});c.units+=n(r.units);c.revenue+=n(r.revenue);c.mrp+=n(r.mrp);u+=n(r.units);v+=n(r.revenue);mv+=n(r.mrp);
   var k=keyOf(r.portal,String(r.sku)),p=RAW.P.get(k),x=bp[k]||(bp[k]={product:p?p.product:String(r.sku),portal:r.portal,units:0,revenue:0,mrp:0});x.units+=n(r.units);x.revenue+=n(r.revenue);x.mrp+=n(r.mrp);});
  var L=Object.keys(by).map(function(k){var c=by[k];c.share=v?c.revenue/v:0;return c;});
  var cols=[{k:'city',label:'City',cls:'t'},{k:'units',label:'Units',fmt:function(x){return num(x);}},{k:'revenue',label:${JSON.stringify(valueLabel).replace(/</g, '\\u003c')},fmt:inr},{k:'share',label:'Share',fmt:function(x){return (x*100).toFixed(1)+'%';}}].concat(hasMrp?[{k:'mrp',label:'MRP value',fmt:inr}]:[]);
  var s=table('tCity',cols,L,{sort:'revenue',total:{units:u,revenue:v,share:v?1:0,mrp:mv}});
  document.getElementById('tCityHint').textContent=L.length+' cit'+(L.length===1?'y':'ies')+' · selected dates and products';
  document.getElementById('csvCity').onclick=function(){csv(b+'_sales_by_city_'+F.from+'_'+F.to+'.csv',cols,s.map(function(x){return Object.assign({},x,{share:Math.round(x.share*1000)/10+'%'});}));};
  if(hasMrp){var pc=function(x){return x?(x*100).toFixed(1)+'%':'\u2014';},PL=Object.keys(bp).map(function(k){var x=bp[k];x.pct=x.mrp?x.revenue/x.mrp:0;return x;});
   var vc=[{k:'product',label:'Product',cls:'t w'},{k:'portal',label:'Platform',cls:'t'},{k:'units',label:'Units',fmt:function(x){return num(x);}},{k:'revenue',label:'Sales value',fmt:inr},{k:'mrp',label:'MRP value',fmt:inr},{k:'pct',label:'Sales as % of MRP',fmt:pc}];
   var vs=table('tVal',vc,PL,{sort:'revenue',total:{units:u,revenue:v,mrp:mv,pct:mv?v/mv:0}});
   document.getElementById('tValHint').textContent=PL.length+' product'+(PL.length===1?'':'s')+' · selected dates and products'+(NOTE?' · '+NOTE:'');
   document.getElementById('csvVal').onclick=function(){csv(b+'_sales_value_and_mrp_'+F.from+'_'+F.to+'.csv',vc,vs.map(function(x){return Object.assign({},x,{pct:Math.round(x.pct*1000)/10+'%'});}));};}}
 if(feed.length){SFdraw=function(){drawStock(feed,ok);};SFdraw();}
}
var r0=render;render=function(){var o=r0.apply(this,arguments);try{draw();}catch(e){console.error(e);}return o;};
try{draw();}catch(e){console.error(e);}
})();</script>`;
  const end = html.lastIndexOf('</body>');
  return end >= 0 ? html.slice(0, end) + script + html.slice(end) : html + script;
}
