import type { AdType, Level, ReportSpec } from './specs';

// Turns the rows of one downloaded report into what Desk keeps: one row per day and object, same metric names for every
// ad type, and the trimming rules that keep storage small. Pure, so it is tested without Amazon or a database.

export interface AdsRow {
  date: string; adType: AdType; level: Level;
  campaignId: string | null; campaignName: string | null; adGroupId: string | null; adGroupName: string | null;
  targetId: string | null; keywordText: string | null; matchType: string | null; targeting: string | null;
  searchTerm: string | null; placement: string | null;
  impressions: number; clicks: number; cost: number; sales: number; orders: number; units: number;
}

type Raw = Record<string, unknown>;

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const int = (v: unknown): number => Math.round(num(v));
const money = (v: unknown): number => Math.round(num(v) * 10000) / 10000;

export function toAdsRow(r: Raw, spec: ReportSpec): AdsRow {
  const sp = spec.adType === 'SP';
  const keyword = str(sp ? r.keyword : r.keywordText);
  return {
    date: String(r.date ?? '').slice(0, 10),
    adType: spec.adType, level: spec.level,
    campaignId: str(r.campaignId), campaignName: str(r.campaignName),
    adGroupId: str(r.adGroupId), adGroupName: str(r.adGroupName),
    targetId: str(r.keywordId ?? r.targetingId),
    keywordText: spec.level === 'TARGET' || spec.level === 'SEARCH_TERM' ? keyword : null,
    matchType: str(r.matchType),
    targeting: str(sp ? r.targeting : (r.targetingText ?? r.targetingExpression)),
    searchTerm: str(r.searchTerm),
    placement: str(r.placementClassification),
    impressions: int(r.impressions), clicks: int(r.clicks), cost: money(r.cost),
    sales: money(sp ? r.sales14d : r.sales), orders: int(sp ? r.purchases14d : r.purchases), units: int(sp ? r.unitsSoldClicks14d : r.unitsSold),
  };
}

/** Search terms are kept only when someone clicked, money was spent or an order came; other levels when anything happened. */
export function keepRow(row: AdsRow): boolean {
  if (row.level === 'SEARCH_TERM') return row.clicks > 0 || row.cost > 0 || row.orders > 0;
  return row.impressions > 0 || row.clicks > 0 || row.cost > 0 || row.orders > 0;
}

export function prepareRows(raw: unknown, spec: ReportSpec): AdsRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => toAdsRow(r as Raw, spec)).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && keepRow(r));
}

// ── Weekly roll-up ────────────────────────────────────────────────────────────

/** The Monday of the week a yyyy-MM-dd day falls in. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

const groupKey = (r: AdsRow) => [r.adType, r.level, r.campaignId ?? r.campaignName, r.adGroupId ?? r.adGroupName, r.targetId, r.keywordText, r.matchType, r.targeting, r.searchTerm, r.placement].join('\u0001');

/** Adds daily rows up into one row per week and object (dated the Monday). */
export function rollUpWeekly(rows: AdsRow[]): AdsRow[] {
  const acc = new Map<string, AdsRow>();
  for (const r of rows) {
    const week = weekStart(r.date);
    const k = `${week}\u0001${groupKey(r)}`;
    const e = acc.get(k);
    if (!e) { acc.set(k, { ...r, date: week }); continue; }
    e.impressions += r.impressions; e.clicks += r.clicks; e.cost = money(e.cost + r.cost);
    e.sales = money(e.sales + r.sales); e.orders += r.orders; e.units += r.units;
    // newest names win (campaigns get renamed)
    if (r.date >= week) { e.campaignName = r.campaignName ?? e.campaignName; e.adGroupName = r.adGroupName ?? e.adGroupName; }
  }
  return [...acc.values()];
}

// ── Dates ─────────────────────────────────────────────────────────────────────

/** Today's date in an IANA time zone (the account's own calendar), as yyyy-MM-dd. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Splits [from, to] into windows of at most `max` days, newest first. */
export function windows(from: string, to: string, max = 31): { startDate: string; endDate: string }[] {
  const out: { startDate: string; endDate: string }[] = [];
  let end = to;
  while (end >= from) {
    const start = addDays(end, -(max - 1)) < from ? from : addDays(end, -(max - 1));
    out.push({ startDate: start, endDate: end });
    end = addDays(start, -1);
  }
  return out;
}

/** The UUID Amazon puts in a 425 "duplicate report" answer. */
export function duplicateReportId(body: unknown): string | null {
  const b = (body && typeof body === 'object' ? body : {}) as { detail?: unknown; message?: unknown };
  const m = String(b.detail ?? b.message ?? (typeof body === 'string' ? body : '')).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0] : null;
}

/** Did Amazon refuse the request because of a column? Then retry with the tested columns. */
export function isColumnError(message: string): boolean {
  return /column|configuration\.columns|invalid.*(field|value)/i.test(message);
}
