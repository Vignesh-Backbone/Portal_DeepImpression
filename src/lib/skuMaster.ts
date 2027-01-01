/**
 * The price and cost master (Vineeth, 1 Jan 2027): for every brand, each platform's SKUs with the platform's own code,
 * MRP, selling price, GST, what the platform keeps (fees on a marketplace, margin where it buys on POs) and the cost of
 * a unit. The KAM or the brand sets the prices at the start of each month. From it: profit per unit, the ACoS at which
 * ads eat all of it (break-even), and the month's P&L per SKU from the units sold and the ads spent.
 *
 * Nothing here touches the network or the database.
 */
import { guessModel, skuKey } from '@/lib/planning';
import type { Line } from '@/lib/commandCentre';

export type Kind = 'SELLER' | 'VENDOR';
/** A platform that buys on purchase orders keeps a margin; a marketplace charges fees on each sale. */
export const kindOf = (platform: string): Kind => (guessModel(platform) === 'PO' ? 'VENDOR' : 'SELLER');
export const KIND_LABEL: Record<Kind, string> = { SELLER: 'Marketplace', VENDOR: 'PO based' };

export interface PriceRow {
  brand: string; platform: string; sku: string;
  code: string | null; product: string | null;
  mrp: number | null; price: number | null; gstPct: number | null; feePct: number | null; marginPct: number | null; cogs: number | null;
}
export const FIELDS = ['mrp', 'price', 'gstPct', 'feePct', 'marginPct', 'cogs'] as const;
export type Field = (typeof FIELDS)[number];

export const priceKey = (r: { brand: string; platform: string; sku: string }) => `${r.brand.trim().toLowerCase()}|${skuKey(r.platform, r.sku)}`;
export const priceId = (r: { brand: string; platform: string; sku: string }, month: string) => `${priceKey(r)}|${month}`;
export const isMonth = (m: unknown): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** Of a SKU's saved rows, the one in force in a month: the latest that starts in or before it. */
export function inForce<T extends { month: string }>(rows: T[], month: string): T | null {
  let best: T | null = null;
  for (const r of rows) if (r.month <= month && (!best || r.month > best.month)) best = r;
  return best;
}

export interface Unit {
  /** what is still to fill before a profit can be told */
  missing: string[];
  tax: number | null; platform: number | null; net: number | null; profit: number | null;
  /** profit before ads as a share of the selling price: ads at this ACoS leave nothing */
  breakEven: number | null;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One unit at the master's figures. The customer pays `price` with tax. A marketplace takes its fees (% of the price);
 * a PO based platform keeps its margin (% of the price) and the brand bills the rest. GST comes off what the brand
 * receives. What is left, less the cost of the unit, is the profit before ads.
 */
export function unitOf(r: Pick<PriceRow, 'platform' | Field>): Unit {
  const kind = kindOf(r.platform), cut = kind === 'VENDOR' ? r.marginPct : r.feePct;
  const missing = [r.price == null || r.price <= 0 ? 'selling price' : '', cut == null ? (kind === 'VENDOR' ? 'platform margin' : 'platform fees') : '', r.gstPct == null ? 'GST' : '', r.cogs == null ? 'COGS' : ''].filter(Boolean);
  if (r.price == null || r.price <= 0) return { missing, tax: null, platform: null, net: null, profit: null, breakEven: null };
  const price = r.price, g = (r.gstPct ?? 0) / 100, platform = price * ((cut ?? 0) / 100);
  // marketplace: tax is on the customer's price; PO based: on what the brand bills the platform
  const taxed = kind === 'VENDOR' ? price - platform : price, tax = taxed - taxed / (1 + g), net = price - platform - tax;
  const done = !missing.length, profit = done ? net - (r.cogs ?? 0) : null;
  return { missing, tax: r2(tax), platform: r2(platform), net: r2(net), profit: profit == null ? null : r2(profit), breakEven: profit == null ? null : profit / price };
}

// ── the month's P&L ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface Sold { platform: string; sku: string; product: string; units: number; revenue: number; adSpend: number; adSales: number }
/** A brand's lines of one month, added up per platform and SKU. */
export function soldIn(lines: Line[], month: string): Sold[] {
  const m = new Map<string, Sold>();
  for (const l of lines) {
    if (l.date.slice(0, 7) !== month) continue;
    const k = skuKey(l.platform, l.sku), e = m.get(k) ?? { platform: l.platform, sku: l.sku, product: l.product, units: 0, revenue: 0, adSpend: 0, adSales: 0 };
    e.units += l.units; e.revenue += l.revenue; e.adSpend += l.adSpend; e.adSales += l.adSales;
    if (!e.product && l.product) e.product = l.product;
    m.set(k, e);
  }
  return [...m.values()];
}

export interface PnlLine extends Sold {
  kind: Kind; code: string | null; unit: Unit;
  /** units at the master's selling price: the P&L is worked on this, so it moves with the price the brand set */
  sales: number | null; tax: number | null; platformCut: number | null; cogs: number | null;
  beforeAds: number | null; profit: number | null;
  acos: number | null;
  /** ads spent beyond break-even on this SKU */
  over: boolean;
}
/**
 * A SKU's month: units sold at the master's figures, less the ads spent. Ads with no SKU of their own (a line with
 * spend and no units) still count: their profit is the spend, lost.
 */
export function pnlLine(s: Sold, row: PriceRow | null): PnlLine {
  const blank: Pick<PriceRow, Field> = { mrp: null, price: null, gstPct: null, feePct: null, marginPct: null, cogs: null };
  const unit = unitOf({ platform: s.platform, ...(row ?? blank) }), kind = kindOf(s.platform);
  const acos = s.adSpend > 0 ? (s.adSales > 0 ? s.adSpend / s.adSales : null) : null;
  const priced = row?.price != null && row.price > 0;
  const sales = priced ? r2(s.units * row!.price!) : null, tax = unit.tax == null ? null : r2(unit.tax * s.units), platformCut = unit.platform == null ? null : r2(unit.platform * s.units);
  const cogs = row?.cogs == null ? null : r2(row.cogs * s.units);
  const beforeAds = s.units === 0 ? 0 : unit.profit == null ? null : r2(unit.profit * s.units), profit = beforeAds == null ? null : r2(beforeAds - s.adSpend);
  const over = s.adSpend > 0 && unit.breakEven != null && (acos == null || acos > unit.breakEven);
  return { ...s, kind, code: row?.code ?? null, unit, sales, tax, platformCut, cogs, beforeAds, profit, acos, over };
}

export interface PnlTotal { units: number; sales: number; tax: number; platformCut: number; cogs: number; adSpend: number; adSales: number; profit: number | null; /** SKUs with sales whose profit cannot be told yet */ open: number }
export function totalOf(lines: PnlLine[]): PnlTotal {
  const t: PnlTotal = { units: 0, sales: 0, tax: 0, platformCut: 0, cogs: 0, adSpend: 0, adSales: 0, profit: 0, open: 0 };
  for (const l of lines) {
    t.units += l.units; t.sales += l.sales ?? 0; t.tax += l.tax ?? 0; t.platformCut += l.platformCut ?? 0; t.cogs += l.cogs ?? 0; t.adSpend += l.adSpend; t.adSales += l.adSales;
    if (l.profit == null) t.open++; else if (t.profit != null) t.profit += l.profit;
  }
  if (t.open) t.profit = null;
  return t;
}

// ── the Excel file ───────────────────────────────────────────────────────────────────────────────────────────────────

type Cell = string | number | null;
export const PRICE_HEAD = ['Brand', 'Platform', 'SKU', 'Code (ASIN / FSN)', 'Product', 'Type', 'MRP', 'Selling price (with tax)', 'GST %', 'Platform fees % (marketplace)', 'Platform margin % (PO based)', 'COGS per unit (before tax)', 'Profit per unit before ads', 'Break-even ACoS %', 'Units this month'];
const pct = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 10);

export function priceSheet(rows: (PriceRow & { units?: number })[]): Cell[][] {
  return [PRICE_HEAD, ...rows.map((r): Cell[] => {
    const u = unitOf(r);
    return [r.brand, r.platform, r.sku, r.code, r.product, KIND_LABEL[kindOf(r.platform)], r.mrp, r.price, r.gstPct, r.feePct, r.marginPct, r.cogs, u.profit, pct(u.breakEven), r.units ?? null];
  })];
}

const num = (v: unknown, max: number): number | null | undefined => {
  if (v == null || String(v).trim() === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,%₹$£\s]|AED|INR/gi, ''));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};
/**
 * Reads a filled master back. Rows are matched by Brand, Platform and SKU. A row with none of the three is skipped
 * silently; one that lacks any of them, or has a figure that is not a number, is counted as skipped. The worked-out
 * columns (profit, break-even, units) are not read.
 */
export function readPriceSheet(rows: unknown[][]): { rows: PriceRow[]; skipped: number } {
  const out: PriceRow[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const [brand, platform, sku] = [r[0], r[1], r[2]].map((v) => String(v ?? '').trim());
    if (!brand && !platform && !sku) continue;
    const f = [num(r[6], 1e7), num(r[7], 1e7), num(r[8], 100), num(r[9], 100), num(r[10], 100), num(r[11], 1e7)];
    if (!brand || !platform || !sku || f.some((x) => x === undefined)) { skipped++; continue; }
    const text = (v: unknown) => String(v ?? '').trim().slice(0, 300) || null;
    out.push({ brand: brand.toLowerCase(), platform, sku, code: text(r[3]), product: text(r[4]), mrp: f[0]!, price: f[1]!, gstPct: f[2]!, feePct: f[3]!, marginPct: f[4]!, cogs: f[5]! });
  }
  return { rows: out, skipped };
}

export function pnlSheet(lines: PnlLine[]): Cell[][] {
  const t = totalOf(lines);
  return [
    ['Platform', 'SKU', 'Code', 'Product', 'Type', 'Units', 'Sales at selling price', 'GST', 'Platform fees / margin', 'COGS', 'Profit before ads', 'Ads spend', 'Ads sales', 'Profit', 'ACoS %', 'Break-even ACoS %', 'Still to fill'],
    ...lines.map((l): Cell[] => [l.platform, l.sku, l.code, l.product, KIND_LABEL[l.kind], l.units, l.sales, l.tax, l.platformCut, l.cogs, l.beforeAds, r2(l.adSpend), r2(l.adSales), l.profit, pct(l.acos), pct(l.unit.breakEven), l.units > 0 ? l.unit.missing.join(', ') : '']),
    ['Total', '', '', '', '', t.units, r2(t.sales), r2(t.tax), r2(t.platformCut), r2(t.cogs), null, r2(t.adSpend), r2(t.adSales), t.profit == null ? null : r2(t.profit), t.adSales > 0 ? pct(t.adSpend / t.adSales) : null, null, t.open ? `${t.open} SKUs need figures` : ''],
  ];
}
