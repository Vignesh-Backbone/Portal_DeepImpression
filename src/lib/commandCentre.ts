/**
 * Command Centre maths: turns the daily brand files (CcDelta rows) into what the pages show.
 * No database here, so it can be tested on its own.
 */
/** `stamp` is when the file was saved: two runs can save a file for the same day, and the later one wins line by line. */
export interface DeltaRow { brand: string; kind: string; runDate: string; tabs: unknown; stamp?: string }

export interface DayLine { date: string; revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null }
export interface Totals { revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null }
export interface PlatformView {
  platform: string; lastDate: string; last7: Totals; prev7: Totals;
  unitsChange: number | null; revenueChange: number | null; acos: number | null; prevAcos: number | null; days: DayLine[];
}
export interface SkuView { platform: string; sku: string; product: string; revenue: number; units: number; adSpend: number; adSales: number; prevUnits: number; stock: number | null }
export interface Alert { level: 'critical' | 'watch'; kind: 'sales' | 'acos' | 'stale'; brand: string; brandName: string; platform: string; title: string; detail: string }
export interface BrandView {
  slug: string; name: string; currency: string; runDate: string; lastDate: string;
  last7: Totals; prev7: Totals; revenueChange: number | null; unitsChange: number | null; acos: number | null; tacos: number | null;
  platforms: PlatformView[]; skus: SkuView[]; days: DayLine[]; alerts: Alert[];
}

export const TARGET_ACOS = 0.3;
const DROP = 0.2, DROP_CRITICAL = 0.4, MIN_UNITS = 7;

const NAMES: Record<string, string> = { 'bsy-noni': 'BSY Noni', 'tpv-philips': 'TPV Philips', 'tpv-aoc': 'TPV AOC', 'nibit-distribution-uae': 'Nibit Distribution UAE', 'salpido-cocoblu': 'Salpido (Cocoblu)', 'salpido-jins': 'Salpido (Jins)', 'hoi-polloi': 'Hoi Polloi', 'double-horse': 'Double Horse', 'boat-uae': 'boAt UAE', 'boat-ksa': 'boAt KSA' };
export const brandName = (slug: string) => NAMES[slug] ?? slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

const currencyOf = (platforms: string[]) => platforms.some((p) => /ksa|\.sa$/i.test(p)) ? 'SAR' : platforms.some((p) => /\.ae|uae|noon/i.test(p)) ? 'AED' : platforms.some((p) => /amazon\.com$|amazon us/i.test(p)) ? 'USD' : 'INR';

const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; };
const clean = (v: unknown) => String(v ?? '').replace(/^"+|"+$/g, '').replace(/^SKU:/i, '').trim();

/** A tab is rows of cells with the column names first. Returns objects, skipping anything malformed. */
export function tabRows(tabs: unknown, name: string): Record<string, unknown>[] {
  const t = (tabs as Record<string, unknown> | null)?.[name];
  if (!Array.isArray(t) || !Array.isArray(t[0])) return [];
  const head = (t[0] as unknown[]).map(String);
  return t.slice(1).filter(Array.isArray).map((r) => Object.fromEntries(head.map((h, i) => [h, (r as unknown[])[i]])));
}

interface Line { date: string; platform: string; sku: string; product: string; revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null; stock: number | null }

/** Every day/platform/SKU line of one brand. A later run's figure for the same day replaces an earlier one. */
export function mergeLines(deltas: DeltaRow[]): Line[] {
  const byKey = new Map<string, Line>();
  for (const d of [...deltas].sort((a, b) => a.runDate.localeCompare(b.runDate) || (a.stamp ?? '').localeCompare(b.stamp ?? ''))) {
    const src = d.kind === 'sales' ? tabRows(d.tabs, 'DB_SkuDaily') : d.kind === 'kam' ? tabRows(d.tabs, 'KAM_Upload') : [];
    for (const r of src) {
      const date = String(r.date ?? '').slice(0, 10), platform = String(r.portal ?? '').trim(), sku = clean(r.sku);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !platform || !sku) continue;
      byKey.set(`${date}|${platform}|${sku}`, {
        date, platform, sku, product: clean(r.product) || sku,
        revenue: num(r.revenue), units: num(r.units), orders: num(r.orders), adSpend: num(r.ad_spend), adSales: num(r.ad_sales),
        profit: r.net_profit === '' || r.net_profit == null ? null : num(r.net_profit),
        stock: r.stock_units == null || r.stock_units === '' ? null : num(r.stock_units),
      });
    }
  }
  return [...byKey.values()];
}

const zero = (): Totals => ({ revenue: 0, units: 0, orders: 0, adSpend: 0, adSales: 0, profit: null });
function add(t: Totals, l: { revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null }) {
  t.revenue += l.revenue; t.units += l.units; t.orders += l.orders; t.adSpend += l.adSpend; t.adSales += l.adSales;
  if (l.profit != null) t.profit = (t.profit ?? 0) + l.profit;
}
const round = (t: Totals): Totals => ({ revenue: Math.round(t.revenue), units: t.units, orders: t.orders, adSpend: Math.round(t.adSpend), adSales: Math.round(t.adSales), profit: t.profit == null ? null : Math.round(t.profit) });
export const shiftDay = (day: string, by: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + by); return d.toISOString().slice(0, 10); };
const change = (now: number, before: number) => (before > 0 ? now / before - 1 : null);
/** Ad spend as a share of ad sales. Spend with no ad sales counts as 9.99 (shown as "no ad sales"). */
const acosOf = (t: Totals) => (t.adSpend > 0 ? (t.adSales > 0 ? t.adSpend / t.adSales : 9.99) : null);

function daily(lines: Line[]): DayLine[] {
  const m = new Map<string, Totals>();
  for (const l of lines) { if (!m.has(l.date)) m.set(l.date, zero()); add(m.get(l.date)!, l); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, t]) => ({ date, ...round(t) }));
}
function windows(lines: Line[], last: string) {
  const a = zero(), b = zero(), from = shiftDay(last, -6), prevFrom = shiftDay(last, -13);
  for (const l of lines) { if (l.date >= from && l.date <= last) add(a, l); else if (l.date >= prevFrom && l.date < from) add(b, l); }
  return { last7: round(a), prev7: round(b) };
}

export function buildBrand(slug: string, deltas: DeltaRow[], today: string): BrandView | null {
  const lines = mergeLines(deltas);
  if (!lines.length) return null;
  const name = brandName(slug), names = [...new Set(lines.map((l) => l.platform))].sort();
  const lastDate = lines.reduce((m, l) => (l.date > m ? l.date : m), '');
  const runDate = deltas.reduce((m, d) => (d.runDate > m ? d.runDate : m), '');
  const alerts: Alert[] = [];
  const money = (v: number) => Math.round(v).toLocaleString('en-IN');

  const platforms = names.map((platform): PlatformView => {
    const L = lines.filter((l) => l.platform === platform), last = L.reduce((m, l) => (l.date > m ? l.date : m), '');
    const { last7, prev7 } = windows(L, last);
    const unitsChange = change(last7.units, prev7.units), acos = acosOf(last7), prevAcos = acosOf(prev7);
    if (unitsChange != null && prev7.units >= MIN_UNITS && unitsChange <= -DROP) {
      alerts.push({ level: unitsChange <= -DROP_CRITICAL ? 'critical' : 'watch', kind: 'sales', brand: slug, brandName: name, platform,
        title: `Daily run rate down ${Math.round(-unitsChange * 100)}%`,
        detail: `${(last7.units / 7).toFixed(1)} units a day in the 7 days to ${last} against ${(prev7.units / 7).toFixed(1)} the week before. Sales ${money(last7.revenue)} against ${money(prev7.revenue)}.` });
    }
    if (acos != null && acos > TARGET_ACOS) {
      alerts.push({ level: acos > TARGET_ACOS * 1.5 ? 'critical' : 'watch', kind: 'acos', brand: slug, brandName: name, platform,
        title: acos >= 9.99 ? 'Ad spend with no ad sales' : `ACoS ${(acos * 100).toFixed(0)}% against a ${TARGET_ACOS * 100}% target`,
        detail: `Last 7 days: ad spend ${money(last7.adSpend)}, ad sales ${money(last7.adSales)}.${prevAcos != null && prevAcos < 9.99 ? ` Week before: ${(prevAcos * 100).toFixed(0)}%.` : ''}` });
    }
    return { platform, lastDate: last, last7, prev7, unitsChange, revenueChange: change(last7.revenue, prev7.revenue), acos, prevAcos, days: daily(L).slice(-30) };
  });

  const gap = Math.round((Date.parse(today) - Date.parse(lastDate)) / 864e5);
  if (gap > 3) alerts.push({ level: gap > 7 ? 'critical' : 'watch', kind: 'stale', brand: slug, brandName: name, platform: '', title: `No new data for ${gap} days`, detail: `The latest figures are for ${lastDate}. Check that the morning run and the KAM uploads are arriving.` });

  // each platform is measured over its own latest 7 days, then added up
  const last7 = zero(), prev7 = zero();
  for (const p of platforms) { add(last7, p.last7); add(prev7, p.prev7); }

  const skuMap = new Map<string, SkuView>();
  for (const p of platforms) {
    const from = shiftDay(p.lastDate, -6), prevFrom = shiftDay(p.lastDate, -13);
    for (const l of lines) {
      if (l.platform !== p.platform || l.date < prevFrom || l.date > p.lastDate) continue;
      const k = `${l.platform}|${l.sku}`;
      if (!skuMap.has(k)) skuMap.set(k, { platform: l.platform, sku: l.sku, product: l.product, revenue: 0, units: 0, adSpend: 0, adSales: 0, prevUnits: 0, stock: null });
      const s = skuMap.get(k)!;
      if (l.date >= from) { s.revenue += l.revenue; s.units += l.units; s.adSpend += l.adSpend; s.adSales += l.adSales; if (l.stock != null) s.stock = l.stock; }
      else s.prevUnits += l.units;
    }
  }
  const skus = [...skuMap.values()].filter((s) => s.revenue || s.units || s.adSpend || s.prevUnits)
    .map((s) => ({ ...s, revenue: Math.round(s.revenue), adSpend: Math.round(s.adSpend), adSales: Math.round(s.adSales) }))
    .sort((a, b) => b.revenue - a.revenue || b.adSpend - a.adSpend).slice(0, 60);

  return {
    slug, name, currency: currencyOf(names), runDate, lastDate, last7: round(last7), prev7: round(prev7),
    revenueChange: change(last7.revenue, prev7.revenue), unitsChange: change(last7.units, prev7.units),
    acos: acosOf(last7), tacos: last7.revenue > 0 && last7.adSpend > 0 ? last7.adSpend / last7.revenue : null,
    platforms, skus, days: daily(lines).slice(-30), alerts,
  };
}

export function buildAll(deltas: DeltaRow[], today: string) {
  const by = new Map<string, DeltaRow[]>();
  for (const d of deltas) { if (!by.has(d.brand)) by.set(d.brand, []); by.get(d.brand)!.push(d); }
  const brands = [...by.entries()].map(([slug, rows]) => buildBrand(slug, rows, today)).filter((b): b is BrandView => !!b).sort((a, b) => a.name.localeCompare(b.name));
  const alerts = brands.flatMap((b) => b.alerts).sort((a, b) => (a.level === b.level ? a.brandName.localeCompare(b.brandName) : a.level === 'critical' ? -1 : 1));
  const lastRun = deltas.reduce((m, d) => (d.runDate > m ? d.runDate : m), '');
  return { brands, alerts, lastRun };
}
export type CommandCentreData = ReturnType<typeof buildAll>;
