/**
 * A dashboards-only brand's profit and loss per platform (HAMMER; Vineeth, 1 Jan 2027): "apart from the COGS and
 * platform charges, let the client fill in their other fixed expenses, to get a clear P&L for each platform", with
 * the P&L of each SKU and its break-even ACoS. Pure sums: no Drive, no database.
 *
 * One unit of a product on a platform:
 *   sales          = the invoice price to the platform, without GST (what the brand earns for the unit)
 *   platform charges = a % of those sales: the product's own rate if it has one, else the platform's
 *   COGS           = the brand's cost of the unit
 *   profit before ads = sales - platform charges - COGS
 *   break-even ACoS   = profit before ads / sales: the share of sales that can go to ads before the unit loses money.
 *                       Platforms report ad sales at the shelf price, so it is also given against the MRP.
 * A platform's month: the units it sold at those figures, less its ad spend and its fixed expenses. A fixed expense
 * entered for "All platforms" is shared by each platform's sales in that month.
 */
import type { PriceRow } from '@/lib/brandPriceRules';

export const ALL = 'All platforms';
export const DEFAULT_GST = 18;
export interface PlatformRate { chargePct: number; gstPct: number }
export interface Expense { id: string; platform: string; month: string; label: string; amount: number; by: string; at: string }
export interface PnlInputs { platforms: Record<string, PlatformRate>; expenses: Expense[] }
export interface Sold { month: string; platform: string; sku: string; product: string; units: number; adSpend: number }

export interface SkuLine {
  platform: string; sku: string; product: string; units: number; mrp: number | null;
  /** per unit, without GST; null = no invoice price yet */ price: number | null; cogs: number | null; chargePct: number;
  /** per unit */ charges: number | null; profitUnit: number | null; breakEven: number | null; breakEvenMrp: number | null;
  sales: number | null; cogsTotal: number | null; chargesTotal: number | null; profit: number | null; marginPct: number | null;
  missing: 'price' | 'cogs' | null;
}
export interface PlatformPnl {
  platform: string; units: number; sales: number; cogs: number; charges: number; contribution: number; adSpend: number; fixed: number; profit: number;
  /** units sold of products whose profit cannot be told: no invoice price, or no COGS */ openUnits: number; openSkus: number; acos: number | null; marginPct: number | null;
}
export interface PnlView { month: string; platforms: PlatformPnl[]; total: PlatformPnl; skus: SkuLine[]; expenses: Expense[] }

const r2 = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown) => String(v ?? '').trim();
const isMonth = (m: unknown): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const rateOf = (inputs: PnlInputs, platform: string): PlatformRate => {
  const k = Object.keys(inputs.platforms).find((p) => p.toLowerCase() === platform.toLowerCase());
  return { chargePct: k ? inputs.platforms[k].chargePct : 0, gstPct: k ? inputs.platforms[k].gstPct : DEFAULT_GST };
};

/** The page's own lines (see loadMarketSold) as units and ad spend per month, platform and product. */
export function soldOf(lines: unknown[][]): Sold[] {
  const by = new Map<string, Sold>();
  for (const l of lines) {
    if (!Array.isArray(l)) continue;
    const month = text(l[0]).slice(0, 7), platform = text(l[1]), sku = text(l[2]);
    if (!isMonth(month) || !platform || !sku) continue;
    const k = `${month}|${platform}|${sku}`, s = by.get(k) ?? { month, platform, sku, product: text(l[3]) || sku, units: 0, adSpend: 0 };
    s.units += Number(l[4]) || 0; s.adSpend += Number(l[7]) || 0;
    by.set(k, s);
  }
  return [...by.values()];
}

/** One product's figures for the units it sold. */
export function skuLine(platform: string, sku: string, product: string, units: number, row: PriceRow | null, rate: PlatformRate): SkuLine {
  const withGst = row?.filePrice ?? row?.enteredPrice ?? null, price = withGst == null ? null : withGst / (1 + rate.gstPct / 100);
  const cogs = row?.cogs ?? null, chargePct = row?.chargePct ?? rate.chargePct;
  const charges = price == null ? null : price * chargePct / 100, profitUnit = price == null || cogs == null ? null : price - (charges as number) - cogs;
  const mrpNet = row?.mrp ? row.mrp / (1 + rate.gstPct / 100) : null;
  const x = (per: number | null) => (per == null ? null : r2(per * units));
  return {
    platform, sku, product: row?.product || product, units, mrp: row?.mrp ?? null, price: price == null ? null : r2(price), cogs, chargePct,
    charges: charges == null ? null : r2(charges), profitUnit: profitUnit == null ? null : r2(profitUnit),
    breakEven: profitUnit == null || !price ? null : profitUnit / price, breakEvenMrp: profitUnit == null || !mrpNet ? null : profitUnit / mrpNet,
    sales: x(price), cogsTotal: x(cogs), chargesTotal: x(charges), profit: x(profitUnit), marginPct: profitUnit == null || !price ? null : profitUnit / price,
    missing: price == null ? 'price' : cogs == null ? 'cogs' : null,
  };
}

const blank = (platform: string): PlatformPnl => ({ platform, units: 0, sales: 0, cogs: 0, charges: 0, contribution: 0, adSpend: 0, fixed: 0, profit: 0, openUnits: 0, openSkus: 0, acos: null, marginPct: null });
function close(p: PlatformPnl): PlatformPnl {
  for (const k of ['sales', 'cogs', 'charges', 'adSpend', 'fixed'] as const) p[k] = r2(p[k]);
  p.contribution = r2(p.sales - p.cogs - p.charges); p.profit = r2(p.contribution - p.adSpend - p.fixed);
  p.acos = p.sales ? p.adSpend / p.sales : null; p.marginPct = p.sales ? p.profit / p.sales : null;
  return p;
}

/** The profit and loss of one month, or of every month together (`month` = ''). */
export function pnlOf(sold: Sold[], prices: PriceRow[], inputs: PnlInputs, month: string): PnlView {
  const rows = new Map(prices.map((r) => [`${r.platform}|${r.sku}`.toLowerCase(), r]));
  const mine = sold.filter((s) => !month || s.month === month), months = new Set(mine.map((s) => s.month));
  const skus = new Map<string, { platform: string; sku: string; product: string; units: number }>(), plats = new Map<string, PlatformPnl>(), salesIn = new Map<string, number>();
  for (const s of mine) {
    const p = plats.get(s.platform) ?? blank(s.platform); plats.set(s.platform, p);
    p.adSpend += s.adSpend;
    if (!s.units) continue;   // an ads line: spend only
    const k = `${s.platform}|${s.sku}`, x = skus.get(k) ?? { platform: s.platform, sku: s.sku, product: s.product, units: 0 };
    x.units += s.units; skus.set(k, x);
    // each month's sales per platform, to share that month's common expenses
    const row = rows.get(k.toLowerCase()) ?? null, l = skuLine(s.platform, s.sku, s.product, s.units, row, rateOf(inputs, s.platform));
    salesIn.set(`${s.month}|${s.platform}`, (salesIn.get(`${s.month}|${s.platform}`) ?? 0) + (l.missing ? 0 : l.sales ?? 0));
  }
  const lines = [...skus.values()].map((x) => skuLine(x.platform, x.sku, x.product, x.units, rows.get(`${x.platform}|${x.sku}`.toLowerCase()) ?? null, rateOf(inputs, x.platform)));
  for (const l of lines) {
    const p = plats.get(l.platform)!;
    p.units += l.units;
    // a product without an invoice price or a COGS is left out of the money lines: half its figures would overstate the profit
    if (l.missing) { p.openUnits += l.units; p.openSkus += 1; continue; }
    p.sales += l.sales ?? 0; p.charges += l.chargesTotal ?? 0; p.cogs += l.cogsTotal ?? 0;
  }
  const expenses = inputs.expenses.filter((e) => (month ? e.month === month : months.has(e.month)));
  for (const e of expenses) {
    const own = [...plats.keys()].find((p) => p.toLowerCase() === e.platform.toLowerCase());
    if (own) { plats.get(own)!.fixed += e.amount; continue; }
    // a common expense: by each platform's sales that month; equally when nothing sold
    const names = [...plats.keys()], total = names.reduce((n, p) => n + (salesIn.get(`${e.month}|${p}`) ?? 0), 0);
    for (const p of names) plats.get(p)!.fixed += names.length ? e.amount * (total ? (salesIn.get(`${e.month}|${p}`) ?? 0) / total : 1 / names.length) : 0;
  }
  const platforms = [...plats.values()].map(close).sort((a, b) => a.platform.localeCompare(b.platform)), total = blank('All platforms');
  for (const p of platforms) for (const k of ['units', 'sales', 'cogs', 'charges', 'adSpend', 'fixed', 'openUnits', 'openSkus'] as const) total[k] += p[k];
  return { month, platforms, total: close(total), skus: lines.sort((a, b) => a.platform.localeCompare(b.platform) || b.units - a.units), expenses };
}

/** The months that have sales or ad spend, newest first. */
export const monthsOf = (sold: Sold[]) => [...new Set(sold.map((s) => s.month))].sort().reverse();

/** What was stored, made safe to read (a first open has nothing). */
export function readInputs(data: unknown): PnlInputs {
  const d = (data ?? {}) as { platforms?: unknown; expenses?: unknown }, platforms: Record<string, PlatformRate> = {};
  for (const [k, v] of Object.entries((d.platforms ?? {}) as Record<string, { chargePct?: unknown; gstPct?: unknown }>)) {
    const c = Number(v?.chargePct), g = Number(v?.gstPct);
    platforms[k] = { chargePct: Number.isFinite(c) && c >= 0 && c < 100 ? c : 0, gstPct: Number.isFinite(g) && g >= 0 && g < 100 ? g : DEFAULT_GST };
  }
  const expenses = (Array.isArray(d.expenses) ? d.expenses : []).map((e) => e as Expense).filter((e) => e && isMonth(e.month) && Number.isFinite(Number(e.amount)) && text(e.label))
    .map((e) => ({ id: text(e.id), platform: text(e.platform) || ALL, month: e.month, label: text(e.label), amount: Number(e.amount), by: text(e.by), at: text(e.at) }));
  return { platforms, expenses };
}

/**
 * What the page sent to save, checked against the platforms the brand has, and laid over what was stored:
 *   { platforms: { <platform>: { chargePct, gstPct } }, month, expenses: [{ id?, platform, label, amount }] }
 * `expenses` is the whole list of `month`: a line left out is removed, a line kept as it was keeps who entered it.
 */
export function applyInputs(body: unknown, was: PnlInputs, platforms: string[], by: string, now: string, newId: () => string): { ok: PnlInputs | null; error: string | null } {
  const b = (body ?? {}) as { platforms?: unknown; month?: unknown; expenses?: unknown };
  const known = (p: unknown) => platforms.find((x) => x.toLowerCase() === text(p).toLowerCase()) ?? null;
  const out: PnlInputs = { platforms: { ...was.platforms }, expenses: was.expenses };
  if (b.platforms !== undefined) {
    if (!b.platforms || typeof b.platforms !== 'object') return { ok: null, error: 'Nothing to save.' };
    for (const [k, v] of Object.entries(b.platforms as Record<string, { chargePct?: unknown; gstPct?: unknown }>)) {
      const p = known(k), c = Number(v?.chargePct === '' || v?.chargePct == null ? 0 : v.chargePct), g = Number(v?.gstPct === '' || v?.gstPct == null ? DEFAULT_GST : v.gstPct);
      if (!p) return { ok: null, error: 'One of the platforms is not on this page. Reload and try again.' };
      if (!(Number.isFinite(c) && c >= 0 && c < 100) || !(Number.isFinite(g) && g >= 0 && g < 100)) return { ok: null, error: `Enter percentages between 0 and 100 for ${p}.` };
      out.platforms[p] = { chargePct: r2(c), gstPct: r2(g) };
    }
  }
  if (b.expenses !== undefined) {
    if (!isMonth(b.month) || !Array.isArray(b.expenses)) return { ok: null, error: 'Choose a month for the expenses.' };
    if (b.expenses.length > 100) return { ok: null, error: 'Too many expense lines for one month.' };
    const month = b.month, old = new Map(was.expenses.filter((e) => e.month === month).map((e) => [e.id, e])), next: Expense[] = [];
    for (const raw of b.expenses as { id?: unknown; platform?: unknown; label?: unknown; amount?: unknown }[]) {
      const label = text(raw?.label).slice(0, 80), amount = Number(text(raw?.amount).replace(/[₹,\s]/g, ''));
      const platform = text(raw?.platform).toLowerCase() === ALL.toLowerCase() || !text(raw?.platform) ? ALL : known(raw?.platform);
      if (!label && !text(raw?.amount)) continue;   // an empty line
      if (!label) return { ok: null, error: 'Name each expense (for example: Salaries).' };
      if (!platform) return { ok: null, error: `Choose a platform for "${label}".` };
      if (!(Number.isFinite(amount) && amount > 0 && amount < 1_000_000_000)) return { ok: null, error: `Enter an amount above 0 for "${label}".` };
      const e = old.get(text(raw?.id)), same = e && e.label === label && e.platform === platform && e.amount === r2(amount);
      next.push(same ? e : { id: e?.id ?? newId(), platform, month, label, amount: r2(amount), by, at: now });
    }
    out.expenses = [...was.expenses.filter((e) => e.month !== month), ...next];
  }
  return b.platforms === undefined && b.expenses === undefined ? { ok: null, error: 'Nothing to save.' } : { ok: out, error: null };
}
