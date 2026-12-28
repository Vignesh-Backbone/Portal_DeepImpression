/**
 * Planning for the KAMs (Vineeth, 27 Dec 2026). Pure maths, tested on its own.
 *
 *   Monthly plan: each SKU's target for next month comes from its sell-out in the last two months: units a day over
 *     the days the platform has figures for, times the days of the month, the growth the KAM expects and the events.
 *     The ads target keeps the same spend a day, scaled to the brand's ad budget when one is entered.
 *   Stock and PO working (Monday, Wednesday, Thursday): the daily run rate (DRR) of the last 30 days against the stock
 *     at the platform and what is on the way. A PO-based SKU (Vendor Central, quick commerce) says how much PO to raise;
 *     an FBA SKU says whether the stock is enough or how much to send.
 */
import { daysIn, forecastMonth, type ForecastEvent } from '@/lib/forecast';
import type { PlanSheet } from '@/lib/kamHome';

export type Model = 'FBA' | 'PO' | 'SELF' | 'UNSET';
export const MODELS: Model[] = ['FBA', 'PO', 'SELF', 'UNSET'];
export const MODEL_LABEL: Record<Model, string> = { FBA: 'FBA', PO: 'PO based', SELF: 'Seller fulfilled', UNSET: 'To confirm' };
/** Days of stock to hold, and the days a replenishment takes to be on sale. */
export const RULES: Record<'FBA' | 'PO', { cover: number; lead: number }> = { FBA: { cover: 45, lead: 10 }, PO: { cover: 30, lead: 10 } };

export interface PLine { date: string; platform: string; sku: string; product: string; revenue: number; units: number; adSpend: number; adSales: number; stock: number | null }
/** One month of a SKU; `days` is how many days of that month the platform has figures for. */
export interface MonthFig { month: string; units: number; revenue: number; adSpend: number; adSales: number; days: number }
export interface SkuBase {
  platform: string; sku: string; product: string; months: [MonthFig, MonthFig];
  /** Over the two months: units a day, selling price, ad spend a day. */
  perDay: number; asp: number; adPerDay: number;
  /** Units a day over the platform's latest 30 days, and how many of those days have figures. */
  drr: number; drrDays: number;
  stock: number | null; stockDate: string | null;
}

export const skuKey = (platform: string, sku: string) => `${platform.trim().toLowerCase()}|${sku.trim().toLowerCase()}`;
const shift = (day: string, by: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + by); return d.toISOString().slice(0, 10); };
export const monthBefore = (m: string, by = 1) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - by); return d.toISOString().slice(0, 7); };

/** What a platform's SKUs are unless the KAM says otherwise: 1P and quick commerce run on POs, Amazon seller accounts on FBA. */
export function guessModel(platform: string): Model {
  if (/vendor|\b1p\b|cocoblu|blinkit|bigbasket|zepto|instamart/i.test(platform)) return 'PO';
  if (/amazon/i.test(platform)) return 'FBA';
  return 'UNSET';
}

/** Every SKU of a brand over two months (`months` = [earlier, later]), from its daily lines. */
export function skuBases(lines: PLine[], months: [string, string]): SkuBase[] {
  const platDays = new Map<string, Set<string>>(), platLast = new Map<string, string>();
  for (const l of lines) {
    const k = `${l.platform}|${l.date.slice(0, 7)}`;
    if (!platDays.has(k)) platDays.set(k, new Set());
    platDays.get(k)!.add(l.date);
    if (l.date > (platLast.get(l.platform) ?? '')) platLast.set(l.platform, l.date);
  }
  const all = new Map<string, Set<string>>();
  for (const l of lines) { if (!all.has(l.platform)) all.set(l.platform, new Set()); all.get(l.platform)!.add(l.date); }
  const bySku = new Map<string, PLine[]>();
  for (const l of lines) { const k = skuKey(l.platform, l.sku); if (!bySku.has(k)) bySku.set(k, []); bySku.get(k)!.push(l); }

  const out: SkuBase[] = [];
  for (const L of bySku.values()) {
    L.sort((a, b) => a.date.localeCompare(b.date));
    const { platform, sku } = L[L.length - 1], product = [...L].reverse().find((l) => l.product && l.product !== l.sku)?.product ?? sku;
    const fig = (month: string): MonthFig => {
      const m = L.filter((l) => l.date.startsWith(month));
      return { month, units: sum(m, 'units'), revenue: sum(m, 'revenue'), adSpend: sum(m, 'adSpend'), adSales: sum(m, 'adSales'), days: platDays.get(`${platform}|${month}`)?.size ?? 0 };
    };
    const a = fig(months[0]), b = fig(months[1]), days = a.days + b.days, units = a.units + b.units, revenue = a.revenue + b.revenue;
    const last = platLast.get(platform)!, from = shift(last, -29);
    const drrDays = [...all.get(platform)!].filter((d) => d >= from).length;
    const withStock = [...L].reverse().find((l) => l.stock != null);
    out.push({
      platform, sku, product, months: [a, b],
      perDay: days ? units / days : 0, asp: units ? revenue / units : 0, adPerDay: days ? (a.adSpend + b.adSpend) / days : 0,
      drr: drrDays ? sum(L.filter((l) => l.date >= from), 'units') / drrDays : 0, drrDays,
      stock: withStock?.stock ?? null, stockDate: withStock?.date ?? null,
    });
  }
  return out.sort((x, y) => x.platform.localeCompare(y.platform) || (y.months[0].revenue + y.months[1].revenue) - (x.months[0].revenue + x.months[1].revenue) || x.sku.localeCompare(y.sku));
}
const sum = (L: PLine[], k: 'units' | 'revenue' | 'adSpend' | 'adSales') => L.reduce((t, l) => t + l[k], 0);

// ── the monthly plan ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface TargetLine { platform: string; sku: string; product: string; units: number; revenue: number; adSpend: number }
export interface TargetTotals { units: number; revenue: number; adSpend: number }
export const totalsOf = (lines: TargetLine[]): TargetTotals => lines.reduce((t, l) => ({ units: t.units + l.units, revenue: t.revenue + l.revenue, adSpend: t.adSpend + l.adSpend }), { units: 0, revenue: 0, adSpend: 0 });

/** How much the month's events add on top of a normal month: 1 = nothing, 1.1 = ten percent more. */
export function eventLift(month: string, events: ForecastEvent[]): number {
  return forecastMonth({ units: 1, revenue: 1 }, month, { growthPct: 0, events }).units / daysIn(month);
}

/** The draft plan for `month`. With `adBudget` (the brand's ad budget for the month) the ads targets are scaled to add up to it. */
export function draftPlan(bases: SkuBase[], month: string, o: { growthPct?: number; lift?: number; adBudget?: number | null } = {}): TargetLine[] {
  const f = daysIn(month) * (1 + (o.growthPct ?? 0) / 100) * (o.lift ?? 1);
  const lines = bases.map((b): TargetLine => {
    const units = Math.round(b.perDay * f);
    return { platform: b.platform, sku: b.sku, product: b.product, units, revenue: Math.round(units * b.asp), adSpend: Math.round(b.adPerDay * f) };
  }).filter((l) => l.units > 0 || l.adSpend > 0);
  const ads = lines.reduce((t, l) => t + l.adSpend, 0);
  if (o.adBudget && o.adBudget > 0 && ads > 0) for (const l of lines) l.adSpend = Math.round((l.adSpend / ads) * o.adBudget);
  return lines;
}

/** A plan the brand approved, in the shape of a plan sheet (one row per platform), so My Brands and the Star of the Month measure against it. */
export function targetSheet(t: { brand: string; month: string; lines: unknown }): PlanSheet {
  const by = new Map<string, { qty: number; value: number; adSpend: number }>();
  for (const l of (Array.isArray(t.lines) ? t.lines : []) as TargetLine[]) {
    const p = by.get(l.platform) ?? { qty: 0, value: 0, adSpend: 0 };
    by.set(l.platform, { qty: p.qty + (l.units || 0), value: p.value + (l.revenue || 0), adSpend: p.adSpend + (l.adSpend || 0) });
  }
  return { id: `${t.brand}|${t.month}`, name: `Approved plan ${t.month}`, brand: t.brand, url: `/planning?brand=${encodeURIComponent(t.brand)}`, rows: [...by].map(([platform, v]) => ({ platform, ...v, refQty: 0, refValue: 0 })) };
}

// ── the stock and PO working ─────────────────────────────────────────────────────────────────────────────────────────

export type StockAction = 'RAISE_PO' | 'SEND_FBA' | 'ENOUGH' | 'NO_STOCK_FIGURE' | 'NO_SALES' | 'SET_TYPE' | 'SELLER_FULFILLED';
export const ACTION_LABEL: Record<StockAction, string> = {
  RAISE_PO: 'Raise PO', SEND_FBA: 'Send to FBA', ENOUGH: 'Enough', NO_STOCK_FIGURE: 'No stock figure', NO_SALES: 'No sales in 30 days',
  SET_TYPE: 'Set FBA or PO first', SELLER_FULFILLED: 'Seller fulfilled',
};
export interface StockLine {
  platform: string; sku: string; product: string; model: Model; drr: number; stock: number | null; inbound: number;
  /** Days the stock at the platform lasts at the DRR; null with no stock figure or no sales. */
  cover: number | null; qty: number; action: StockAction; urgent: boolean; value: number;
}

export function stockLine(b: SkuBase, model: Model, casePack: number, inbound: number): StockLine {
  const base = { platform: b.platform, sku: b.sku, product: b.product, model, drr: b.drr, stock: b.stock, inbound, cover: null as number | null, qty: 0, urgent: false, value: 0 };
  if (b.stock == null) return { ...base, action: 'NO_STOCK_FIGURE' };
  if (b.drr <= 0) return { ...base, action: 'NO_SALES' };
  const cover = b.stock / b.drr;
  if (model === 'UNSET') return { ...base, cover, action: 'SET_TYPE' };
  if (model === 'SELF') return { ...base, cover, action: 'SELLER_FULFILLED' };
  const r = RULES[model], need = Math.max(0, Math.ceil(b.drr * (r.cover + r.lead)) - b.stock - inbound);
  // nothing is asked for while stock and what is on the way still cover the target days
  const short = b.stock + inbound < b.drr * r.cover;
  const qty = !short ? 0 : casePack > 1 ? Math.ceil(need / casePack) * casePack : need;
  return { ...base, cover, qty, value: Math.round(qty * b.asp), urgent: (b.stock + inbound) / b.drr < r.lead, action: qty > 0 ? (model === 'PO' ? 'RAISE_PO' : 'SEND_FBA') : 'ENOUGH' };
}

export const stockSummary = (lines: StockLine[]) => ({
  po: lines.filter((l) => l.action === 'RAISE_PO').length, poQty: lines.filter((l) => l.action === 'RAISE_PO').reduce((t, l) => t + l.qty, 0),
  fba: lines.filter((l) => l.action === 'SEND_FBA').length, fbaQty: lines.filter((l) => l.action === 'SEND_FBA').reduce((t, l) => t + l.qty, 0),
  urgent: lines.filter((l) => l.urgent).length, unset: lines.filter((l) => l.action === 'SET_TYPE').length, noStock: lines.filter((l) => l.action === 'NO_STOCK_FIGURE').length,
});

/** What to order or send today, the ones that run out soonest first. */
export const stockToDo = (lines: StockLine[]) => lines.filter((l) => l.qty > 0).sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.cover ?? 0) - (b.cover ?? 0));

/** India time: is today a stock and PO day (Monday, Wednesday, Thursday)? */
export function isStockDay(now = new Date()): boolean {
  return [1, 3, 4].includes(new Date(now.getTime() + 330 * 60_000).getUTCDay());
}

// ── Excel sheets (rows of cells; the first row is the column names) ──────────────────────────────────────────────────

type Cell = string | number | null;
export const MASTER_HEAD = ['Brand', 'Platform', 'SKU', 'Product', 'Fulfilment (FBA / PO / SELF)', 'Case pack', 'Units month 1', 'Units month 2', 'Units a day (30 days)', 'Stock at platform'];

export function masterRows(brands: { slug: string; bases: SkuBase[]; setup: Map<string, { model: Model; casePack: number }> }[]): Cell[][] {
  return [MASTER_HEAD, ...brands.flatMap((b) => b.bases.map((s): Cell[] => {
    const set = b.setup.get(skuKey(s.platform, s.sku));
    return [b.slug, s.platform, s.sku, s.product, set?.model ?? guessModel(s.platform), set?.casePack ?? 1, s.months[0].units, s.months[1].units, Math.round(s.drr * 10) / 10, s.stock];
  }))];
}

/** Reads a filled SKU master back. Rows with no brand, platform or SKU, or a fulfilment it does not know, are skipped and counted. */
export function readMaster(rows: unknown[][]): { rows: { brand: string; platform: string; sku: string; model: Model; casePack: number }[]; skipped: number } {
  const out: { brand: string; platform: string; sku: string; model: Model; casePack: number }[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const [brand, platform, sku] = [r[0], r[1], r[2]].map((v) => String(v ?? '').trim());
    if (!brand && !platform && !sku) continue;
    const t = String(r[4] ?? '').trim().toUpperCase();
    const model: Model | null = /^FBA/.test(t) ? 'FBA' : /^(PO|VENDOR)/.test(t) ? 'PO' : /^(SELF|SELLER|FBM|EASY)/.test(t) ? 'SELF' : /^(TO CONFIRM|UNSET|)$/.test(t) ? 'UNSET' : null;
    const pack = Math.floor(Number(r[5]));
    if (!brand || !platform || !sku || !model) { skipped++; continue; }
    out.push({ brand, platform, sku, model, casePack: pack >= 1 && pack <= 10000 ? pack : 1 });
  }
  return { rows: out, skipped };
}

export function planRows(lines: TargetLine[], bases: SkuBase[]): Cell[][] {
  const by = new Map(bases.map((b) => [skuKey(b.platform, b.sku), b]));
  const t = totalsOf(lines);
  return [
    ['Platform', 'SKU', 'Product', `Units ${bases[0]?.months[0].month ?? ''}`, `Units ${bases[0]?.months[1].month ?? ''}`, 'Target units', 'Target sales', 'Ads spend target'],
    ...lines.map((l): Cell[] => { const b = by.get(skuKey(l.platform, l.sku)); return [l.platform, l.sku, l.product, b?.months[0].units ?? 0, b?.months[1].units ?? 0, l.units, l.revenue, l.adSpend]; }),
    ['Total', '', '', null, null, t.units, t.revenue, t.adSpend],
  ];
}

export function stockRows(lines: StockLine[]): Cell[][] {
  return [
    ['Platform', 'SKU', 'Product', 'Type', 'Units a day', 'Stock at platform', 'On the way', 'Days of cover', 'What to do', 'Quantity', 'Value'],
    ...lines.map((l): Cell[] => [l.platform, l.sku, l.product, MODEL_LABEL[l.model], Math.round(l.drr * 10) / 10, l.stock, l.inbound, l.cover == null ? null : Math.round(l.cover), ACTION_LABEL[l.action], l.qty || null, l.value || null]),
  ];
}
