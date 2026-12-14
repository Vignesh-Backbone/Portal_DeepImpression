/**
 * A brand's BigBasket reports, as saved to Google Drive each morning (Vineeth, 14 Dec 2026: "Fulva big basket data also
 * started pulling now, update the same to the dashboard also from now on"), turned into upload rows for the Marketplace
 * Dashboard page (see marketDashboard.ts), portal "BigBasket".
 *
 *   <Brand>_BigBasket_Sales_DailyTrend_<from>-<to>.csv            units and MRP sales per day, all products together
 *   <Brand>_BigBasket_Sales_ProductPerformance_<from>-<to>.xlsx   month to date, per product: MRP sales, units, average price
 *   <Brand>_BigBasket_SOR_Stock_MTD_<from>-<to>.xlsx              month to date, per product: opening, GRN, closing stock
 *
 * BigBasket gives no figures per day AND product, so each day's units and sales are split across the products by the
 * month's product mix (the same period's ProductPerformance file). A month's rows then add up to both files exactly:
 * the daily totals to DailyTrend, each product's total to ProductPerformance. Closing stock goes on the stock file's
 * last day. Nothing here touches the network: the caller hands in each file's rows.
 */
import { KAM_HEAD, num } from '@/lib/flipkartRaw';
import type { Tabs } from '@/lib/marketDashboard';

export const BB_PORTAL = 'BigBasket';
export type BbKind = 'daily' | 'products' | 'stock';
export interface BbFile { kind: BbKind; from: string; to: string }
type Grid = unknown[][];

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const pad = (v: string | number) => String(v).padStart(2, '0');

/** What a file is and which days it covers, from its name. Null when it is not one of the brand's BigBasket reports. */
export function bbFile(prefix: string, name: string): BbFile | null {
  if (!name.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = name.slice(prefix.length);
  const kind: BbKind | null = /^Sales_DailyTrend_/i.test(rest) ? 'daily' : /^Sales_ProductPerformance_/i.test(rest) ? 'products' : /^SOR_Stock/i.test(rest) ? 'stock' : null;
  if (!kind) return null;
  // 01-13Dec-2026 · 01-13-Dec-2026 · 13Dec-2026 · 13-Dec-2026 · 28Nov-03Dec-2026
  const iso = (d: string, mon: string, y: string | number) => (MONTHS[mon.toLowerCase()] ? `${y}-${MONTHS[mon.toLowerCase()]}-${pad(d)}` : '');
  let m = /_(\d{1,2})-?([A-Za-z]{3})-(\d{1,2})-?([A-Za-z]{3})-(\d{4})(?:\.\w+)?$/.exec(rest);
  if (m) {
    const y = Number(m[5]) - (MONTHS[m[2].toLowerCase()] > MONTHS[m[4].toLowerCase()] ? 1 : 0);
    const from = iso(m[1], m[2], y), to = iso(m[3], m[4], m[5]);
    return from && to ? { kind, from, to } : null;
  }
  m = /_(?:(\d{1,2})-)?(\d{1,2})-?([A-Za-z]{3})-(\d{4})(?:\.\w+)?$/.exec(rest);
  if (!m) return null;
  const to = iso(m[2], m[3], m[4]), from = iso(m[1] ?? m[2], m[3], m[4]);
  return from && to ? { kind, from, to } : null;
}

/** "order\_date" · "SKU id" · "Closing bal" → "orderdate" · "skuid" · "closingbal". */
const key = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '');
/** A BigBasket SKU id as text: 40,378,545 or 40378545 → "40378545". */
export const bbSku = (v: unknown) => String(v ?? '').replace(/[,\s]/g, '').replace(/\.0+$/, '');

/** The rows under the first row that holds every heading in `need`, as objects keyed by `key`ed heading. */
function table(grid: Grid, ...need: string[]): Record<string, unknown>[] {
  const at = grid.findIndex((r) => { const h = (r ?? []).map(key); return need.every((n) => h.includes(n)); });
  if (at < 0) return [];
  const head = grid[at].map(key);
  return grid.slice(at + 1).filter((r) => r && r.some((c) => c !== null && c !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** The day in a cell: 2026-12-13 00:00:00, an Excel day number, or a Date. */
function dayOf(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '').trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

export const dailyRows = (grid: Grid) => table(grid, 'orderdate').map((r) => ({ date: dayOf(r.orderdate), units: num(r.salequantity), sales: num(r['mrpsalessum'] ?? r.mrpsales) })).filter((r) => r.date);
export const productRows = (grid: Grid) => table(grid, 'skuid', 'skuname').map((r) => ({ sku: bbSku(r.skuid), product: String(r.skuname ?? '').trim(), units: num(r.quantitysold), sales: num(r.mrpsales) })).filter((r) => r.sku);
export const stockRows = (grid: Grid) => table(grid, 'skucode', 'closingbal').map((r) => ({ sku: bbSku(r.skucode), product: String(r.description ?? '').trim(), closing: num(r.closingbal) })).filter((r) => r.sku);

/** Split `total` into whole parts in proportion to `weights`, adding up exactly (largest remainder). */
function share(total: number, weights: number[]): number[] {
  const w = weights.reduce((s, x) => s + x, 0);
  if (!w) return weights.map(() => 0);
  const raw = weights.map((x) => (total * x) / w), out = raw.map(Math.floor);
  let left = Math.round(total - out.reduce((s, x) => s + x, 0));
  raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out;
}

export interface BbParsed { daily: { file: BbFile; grid: Grid }[]; products: { file: BbFile; grid: Grid }[]; stock: { file: BbFile; grid: Grid } | null }

/**
 * The page's upload rows (KAM_Upload, portal BigBasket) from the brand's BigBasket files. Per month, the newest
 * DailyTrend and ProductPerformance are used (both are month to date); stock from the newest SOR stock file.
 */
export function bigbasketTabs(p: BbParsed): Tabs {
  const newestPerMonth = (list: { file: BbFile; grid: Grid }[]) => {
    const by = new Map<string, { file: BbFile; grid: Grid }>();
    for (const f of list) { const m = f.file.to.slice(0, 7), o = by.get(m); if (!o || f.file.to >= o.file.to) by.set(m, f); }
    return by;
  };
  const days = newestPerMonth(p.daily), mixes = newestPerMonth(p.products);
  const names = new Map<string, string>();
  const rows: unknown[][] = [];
  for (const [month, df] of [...days].sort()) {
    const mix = mixes.get(month) ? productRows(mixes.get(month)!.grid) : [];
    mix.forEach((r) => r.product && names.set(r.sku, r.product));
    // each day takes its share of what is left of every product's month total, so the last day closes both totals exactly
    const leftU = mix.map((r) => r.units), leftS = mix.map((r) => r.sales);
    for (const d of dailyRows(df.grid).filter((r) => r.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date))) {
      if (!mix.length) { rows.push([d.date, BB_PORTAL, 'BigBasket · all products', 'BigBasket (no product split yet)', d.units, Math.round(d.sales * 100) / 100, 0, 0, 0, null]); continue; }
      const tu = leftU.reduce((s, x) => s + x, 0), ts = leftS.reduce((s, x) => s + x, 0);
      const units = share(d.units, tu >= d.units ? leftU : mix.map((r) => r.units));     // the files disagree: plain month mix
      const sw = ts >= d.sales - 0.01 ? leftS : mix.map((r) => r.sales), swt = sw.reduce((s, x) => s + x, 0);
      mix.forEach((r, i) => {
        const rev = swt ? Math.round(((d.sales * sw[i]) / swt) * 100) / 100 : 0;
        leftU[i] = Math.max(0, leftU[i] - units[i]); leftS[i] = Math.max(0, leftS[i] - rev);
        if (units[i] || rev) rows.push([d.date, BB_PORTAL, r.sku, r.product, units[i], rev, 0, 0, 0, null]);
      });
    }
  }
  if (p.stock) {
    const day = p.stock.file.to;
    for (const s of stockRows(p.stock.grid)) {
      const hit = rows.find((r) => r[0] === day && r[2] === s.sku);
      if (hit) hit[9] = s.closing;
      else rows.push([day, BB_PORTAL, s.sku, names.get(s.sku) || s.product, 0, 0, 0, 0, 0, s.closing]);
    }
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2])));
  return rows.length ? { KAM_Upload: [KAM_HEAD, ...rows] } : {};
}
