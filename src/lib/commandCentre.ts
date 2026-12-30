/**
 * Command Centre maths: turns the daily brand files (CcDelta rows) into what the pages show.
 * No database here, so it can be tested on its own.
 */
/** `stamp` is when the file was saved: two runs can save a file for the same day, and the later one wins line by line. */
export interface DeltaRow { brand: string; kind: string; runDate: string; tabs: unknown; stamp?: string }

export interface DayLine { date: string; revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null }
export interface Totals { revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null }
/** What the page is asked to show: the latest N days, this month so far, or two picked dates. */
export type Period = { kind: 'last'; days: number } | { kind: 'mtd' } | { kind: 'range'; from: string; to: string };
/** The dates a period covers for one platform, and the equal stretch it is compared with. */
export interface Span { from: string; to: string; prevFrom: string; prevTo: string; days: number }
export interface PlatformView {
  platform: string; lastDate: string; from: string; to: string; cur: Totals; prev: Totals;
  unitsChange: number | null; revenueChange: number | null; acos: number | null; prevAcos: number | null; days: DayLine[];
}
export interface SkuView { platform: string; sku: string; product: string; revenue: number; units: number; adSpend: number; adSales: number; prevUnits: number; stock: number | null }
export interface Alert { level: 'critical' | 'watch'; kind: 'sales' | 'acos' | 'stale' | 'wallet'; brand: string; brandName: string; platform: string; title: string; detail: string }
export interface BrandView {
  slug: string; name: string; currency: string; runDate: string; lastDate: string; firstDate: string;
  cur: Totals; prev: Totals; revenueChange: number | null; unitsChange: number | null; acos: number | null; tacos: number | null;
  platforms: PlatformView[]; skus: SkuView[]; days: DayLine[]; alerts: Alert[];
}

export const TARGET_ACOS = 0.3;
const DROP = 0.2, DROP_CRITICAL = 0.4, MIN_UNITS = 7;

const NAMES: Record<string, string> = { 'bsy-noni': 'BSY Noni', 'bsy-india': 'BSY India', 'bsy-uk': 'BSY UK', 'tpv-philips': 'TPV Philips', 'tpv-aoc': 'TPV AOC', 'nibit-distribution-uae': 'Nibit Distribution UAE', 'salpido-cocoblu': 'Salpido (Cocoblu)', 'salpido-clicktech': 'Salpido (Clicktech)', 'salpido-etrade': 'Salpido (Etrade)', 'salpido-seller': 'Salpido (Seller Central)', 'salpido-jins': 'Salpido (Jins)', 'hoi-polloi': 'Hoi Polloi', 'double-horse': 'Double Horse', 'boat-uae': 'boAt UAE', 'boat-ksa': 'boAt KSA' };
export const brandName = (slug: string) => NAMES[slug] ?? slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

const currencyOf = (platforms: string[]) => platforms.some((p) => /ksa|\.sa$/i.test(p)) ? 'SAR' : platforms.some((p) => /\.ae|uae|noon/i.test(p)) ? 'AED' : platforms.some((p) => /amazon\.com$|amazon us/i.test(p)) ? 'USD' : platforms.some((p) => /\.co\.uk$|amazon uk/i.test(p)) ? 'GBP' : 'INR';

const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; };
const clean = (v: unknown) => String(v ?? '').replace(/^"+|"+$/g, '').replace(/^SKU:/i, '').trim();

/** A tab is rows of cells with the column names first. Returns objects, skipping anything malformed. */
export function tabRows(tabs: unknown, name: string): Record<string, unknown>[] {
  const t = (tabs as Record<string, unknown> | null)?.[name];
  if (!Array.isArray(t) || !Array.isArray(t[0])) return [];
  const head = (t[0] as unknown[]).map(String);
  return t.slice(1).filter(Array.isArray).map((r) => Object.fromEntries(head.map((h, i) => [h, (r as unknown[])[i]])));
}

export interface Line { date: string; platform: string; sku: string; product: string; revenue: number; units: number; orders: number; adSpend: number; adSales: number; profit: number | null; stock: number | null }

/** Every day/platform/SKU line of one brand. A later run's figure for the same day replaces an earlier one. */
export function mergeLines(deltas: DeltaRow[]): Line[] {
  const byKey = new Map<string, Line>();
  for (const d of [...deltas].sort((a, b) => a.runDate.localeCompare(b.runDate) || (a.stamp ?? '').localeCompare(b.stamp ?? ''))) {
    const src = d.kind === 'sales' ? tabRows(d.tabs, 'DB_SkuDaily') : d.kind === 'kam' ? tabRows(d.tabs, 'KAM_Upload') : [];
    // A KAM upload can carry one row for the sales of a product and another for its ad spend on the same day:
    // inside one file those are added up. Across files the later file still replaces the earlier one.
    const inFile = new Map<string, Line>();
    for (const r of src) {
      const date = String(r.date ?? '').slice(0, 10), platform = String(r.portal ?? '').trim(), sku = clean(r.sku);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !platform || !sku) continue;
      const line: Line = {
        date, platform, sku, product: clean(r.product) || sku,
        revenue: num(r.revenue), units: num(r.units), orders: num(r.orders), adSpend: num(r.ad_spend), adSales: num(r.ad_sales),
        profit: r.net_profit === '' || r.net_profit == null ? null : num(r.net_profit),
        stock: r.stock_units == null || r.stock_units === '' ? null : num(r.stock_units),
      };
      const k = `${date}|${platform}|${sku}`, had = d.kind === 'kam' ? inFile.get(k) : undefined;
      if (had) {
        had.revenue += line.revenue; had.units += line.units; had.orders += line.orders; had.adSpend += line.adSpend; had.adSales += line.adSales;
        if (line.profit != null) had.profit = (had.profit ?? 0) + line.profit;
        if (line.stock != null) had.stock = line.stock;
      } else inFile.set(k, line);
    }
    for (const [k, line] of inFile) byKey.set(k, line);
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
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
export const MAX_RANGE_DAYS = 184;
export const WEEK: Period = { kind: 'last', days: 7 };

/** Reads ?period=7d|mtd|30d|60d|custom (&from=&to= for custom). Anything unclear falls back to 7 days. */
export function parsePeriod(period: string | null | undefined, from?: string | null, to?: string | null): Period {
  if (period === 'mtd') return { kind: 'mtd' };
  const m = /^(\d{1,3})d$/.exec(period ?? '');
  if (m && +m[1] >= 1 && +m[1] <= MAX_RANGE_DAYS) return { kind: 'last', days: +m[1] };
  if (period === 'custom' && validDay(from) && validDay(to) && from <= to && daysBetween(from, to) < MAX_RANGE_DAYS) return { kind: 'range', from, to };
  return WEEK;
}

/**
 * The dates one platform is measured over. "Last N days" ends on the platform's own latest day of data (portals report
 * with different delays). Month to date is compared with the same days of the month before; the others with the equal
 * stretch just before.
 */
export function spanOf(period: Period, last: string, today: string): Span {
  if (period.kind === 'mtd') {
    const from = `${today.slice(0, 8)}01`, to = last < today ? last : today, days = Math.max(0, daysBetween(from, to) + 1);
    const before = new Date(`${from}T00:00:00Z`); before.setUTCMonth(before.getUTCMonth() - 1);
    const prevFrom = before.toISOString().slice(0, 10), monthEnd = shiftDay(from, -1), want = shiftDay(prevFrom, days - 1);
    return { from, to, prevFrom, prevTo: want < monthEnd ? want : monthEnd, days };
  }
  const to = period.kind === 'range' ? period.to : last;
  const days = period.kind === 'range' ? daysBetween(period.from, period.to) + 1 : period.days;
  const from = shiftDay(to, -(days - 1));
  return { from, to, prevFrom: shiftDay(from, -days), prevTo: shiftDay(from, -1), days };
}

/** The earliest day of data a period can need, so the loader knows how far back to read. */
export function earliestNeeded(period: Period, today: string): string {
  if (period.kind === 'mtd') return spanOf(period, today, today).prevFrom;
  if (period.kind === 'range') return spanOf(period, today, today).prevFrom;
  return shiftDay(today, -(2 * Math.max(7, period.days) + 10));   // 10 days of slack for portals that report late
}

function windows(lines: Line[], s: Span) {
  const a = zero(), b = zero();
  for (const l of lines) { if (l.date >= s.from && l.date <= s.to) add(a, l); else if (l.date >= s.prevFrom && l.date <= s.prevTo) add(b, l); }
  return { cur: round(a), prev: round(b) };
}

export function buildBrand(slug: string, deltas: DeltaRow[], today: string, period: Period = WEEK): BrandView | null {
  const lines = mergeLines(deltas).sort((a, b) => a.date.localeCompare(b.date));   // in date order, so the latest stock figure wins
  if (!lines.length) return null;
  const name = brandName(slug), names = [...new Set(lines.map((l) => l.platform))].sort();
  const lastDate = lines.reduce((m, l) => (l.date > m ? l.date : m), '');
  const firstDate = lines.reduce((m, l) => (l.date < m ? l.date : m), '9999-12-31');
  const runDate = deltas.reduce((m, d) => (d.runDate > m ? d.runDate : m), '');
  const alerts: Alert[] = [];
  const money = (v: number) => Math.round(v).toLocaleString('en-IN'), cur3 = currencyOf(names);

  const platforms = names.map((platform): PlatformView => {
    const L = lines.filter((l) => l.platform === platform), last = L.reduce((m, l) => (l.date > m ? l.date : m), '');
    // alerts always look at the latest 7 days against the 7 before, whatever period the page shows
    const { cur: last7, prev: prev7 } = windows(L, spanOf(WEEK, last, today));
    const span = spanOf(period, last, today), { cur, prev } = windows(L, span);
    const unitsChange = change(last7.units, prev7.units), acos = acosOf(last7), prevAcos = acosOf(prev7);
    if (unitsChange != null && prev7.units >= MIN_UNITS && unitsChange <= -DROP) {
      alerts.push({ level: unitsChange <= -DROP_CRITICAL ? 'critical' : 'watch', kind: 'sales', brand: slug, brandName: name, platform,
        title: `Daily run rate down ${Math.round(-unitsChange * 100)}%`,
        detail: `${(last7.units / 7).toFixed(1)} units a day in the 7 days to ${last} against ${(prev7.units / 7).toFixed(1)} the week before. Total sales ${cur3} ${money(last7.revenue)} against ${money(prev7.revenue)}.` });
    }
    if (acos != null && acos > TARGET_ACOS) {
      alerts.push({ level: acos > TARGET_ACOS * 1.5 ? 'critical' : 'watch', kind: 'acos', brand: slug, brandName: name, platform,
        title: acos >= 9.99 ? 'Ad spend with no ad sales' : `ACoS ${(acos * 100).toFixed(0)}% against a ${TARGET_ACOS * 100}% target`,
        detail: `7 days to ${last}: ad spend ${cur3} ${money(last7.adSpend)}, sales from ads ${money(last7.adSales)}.${prevAcos != null && prevAcos < 9.99 ? ` Week before: ${(prevAcos * 100).toFixed(0)}%.` : ''}` });
    }
    const chartFrom = span.days >= 30 ? span.from : shiftDay(span.to, -29);
    // no change is shown when the files do not reach back over the whole stretch being compared with
    const first = L.reduce((m, l) => (l.date < m ? l.date : m), '9999-12-31'), covered = first <= span.prevFrom;
    return { platform, lastDate: last, from: span.from, to: span.to, cur, prev, unitsChange: covered ? change(cur.units, prev.units) : null, revenueChange: covered ? change(cur.revenue, prev.revenue) : null,
      acos: acosOf(cur), prevAcos: acosOf(prev), days: daily(L.filter((l) => l.date >= chartFrom && l.date <= span.to)) };
  });

  const gap = Math.round((Date.parse(today) - Date.parse(lastDate)) / 864e5);
  if (gap > 3) alerts.push({ level: gap > 7 ? 'critical' : 'watch', kind: 'stale', brand: slug, brandName: name, platform: '', title: `No new data for ${gap} days`, detail: `The latest figures are for ${lastDate}. Check that the morning run and the KAM uploads are arriving.` });

  // each platform is measured over its own dates (see spanOf), then added up
  const cur = zero(), prev = zero();
  for (const p of platforms) { add(cur, p.cur); add(prev, p.prev); }

  const skuMap = new Map<string, SkuView>();
  for (const p of platforms) {
    const { from, to, prevFrom, prevTo } = spanOf(period, p.lastDate, today);
    for (const l of lines) {
      if (l.platform !== p.platform || !((l.date >= from && l.date <= to) || (l.date >= prevFrom && l.date <= prevTo))) continue;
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

  // a brand's change needs its files to reach back over the whole earlier stretch (a platform added later simply had no sales then)
  const uncovered = firstDate > platforms.reduce((m, p) => { const f = spanOf(period, p.lastDate, today).prevFrom; return f < m ? f : m; }, '9999-12-31');
  const chartFrom = platforms.reduce((m, p) => (p.days[0] && p.days[0].date < m ? p.days[0].date : m), '9999-12-31');
  const chartTo = platforms.reduce((m, p) => (p.to > m ? p.to : m), '');
  return {
    slug, name, currency: currencyOf(names), runDate, lastDate, firstDate, cur: round(cur), prev: round(prev),
    revenueChange: uncovered ? null : change(cur.revenue, prev.revenue), unitsChange: uncovered ? null : change(cur.units, prev.units),
    acos: acosOf(cur), tacos: cur.revenue > 0 && cur.adSpend > 0 ? cur.adSpend / cur.revenue : null,
    platforms, skus, days: daily(lines.filter((l) => l.date >= chartFrom && l.date <= chartTo)), alerts,
  };
}

export function buildAll(deltas: DeltaRow[], today: string, period: Period = WEEK) {
  const by = new Map<string, DeltaRow[]>();
  for (const d of deltas) { if (!by.has(d.brand)) by.set(d.brand, []); by.get(d.brand)!.push(d); }
  const brands = [...by.entries()].map(([slug, rows]) => buildBrand(slug, rows, today, period)).filter((b): b is BrandView => !!b).sort((a, b) => a.name.localeCompare(b.name));
  const alerts = brands.flatMap((b) => b.alerts).sort((a, b) => (a.level === b.level ? a.brandName.localeCompare(b.brandName) : a.level === 'critical' ? -1 : 1));
  const lastRun = deltas.reduce((m, d) => (d.runDate > m ? d.runDate : m), '');
  return { brands, alerts, lastRun };
}
export type CommandCentreData = ReturnType<typeof buildAll>;

/** Everything flagged for one brand on one platform, shown as a single card. */
export interface AlertGroup { level: Alert['level']; brand: string; brandName: string; platform: string; items: Alert[] }

/** One group per brand and platform, in the order given; a group is critical when any of its alerts is. */
export function groupAlerts(alerts: Alert[]): AlertGroup[] {
  const by = new Map<string, AlertGroup>();
  for (const a of alerts) {
    const k = `${a.brand}|${a.platform}`, g = by.get(k);
    if (g) { g.items.push(a); if (a.level === 'critical') g.level = 'critical'; }
    else by.set(k, { level: a.level, brand: a.brand, brandName: a.brandName, platform: a.platform, items: [a] });
  }
  return [...by.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === 'critical' ? -1 : 1));
}
