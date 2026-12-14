import { add, zero, type Totals } from './metrics';

// Groups stored rows by a key (campaign, search term, target, placement) and adds them up. Pure.

export interface StoredRow extends Totals {
  date: string; period: string; adType: string; level: string;
  campaignId: string | null; campaignName: string | null; adGroupId: string | null; adGroupName: string | null;
  targetId: string | null; keywordText: string | null; matchType: string | null; targeting: string | null;
  searchTerm: string | null; placement: string | null;
}

export interface Group<K> { key: string; first: StoredRow; totals: Totals; extra: K }

export function groupRows<K = undefined>(rows: StoredRow[], keyOf: (r: StoredRow) => string | null, extra?: (r: StoredRow, prev: K | undefined) => K): Group<K>[] {
  const map = new Map<string, Group<K>>();
  for (const r of rows) {
    const key = keyOf(r);
    if (key === null) continue;
    let g = map.get(key);
    if (!g) { g = { key, first: r, totals: zero(), extra: undefined as K }; map.set(key, g); }
    add(g.totals, r);
    if (r.date >= g.first.date) g.first = r; // newest names win
    if (extra) g.extra = extra(r, g.extra);
  }
  return [...map.values()];
}

export const totalOf = (rows: Totals[]): Totals => rows.reduce((a, r) => add(a, r), zero());

const k = (...parts: (string | null)[]) => parts.map((p) => p ?? '').join('|');

export const campaignKey = (r: StoredRow) => k(r.adType, r.campaignId ?? r.campaignName);
export const searchTermKey = (r: StoredRow) => (r.searchTerm ? k(r.adType, r.campaignId ?? r.campaignName, r.adGroupId ?? r.adGroupName, r.searchTerm.toLowerCase(), r.keywordText, r.matchType) : null);
export const targetKey = (r: StoredRow) => (r.targetId ? k(r.adType, r.targetId) : k(r.adType, r.campaignName, r.adGroupName, r.keywordText ?? r.targeting, r.matchType));
export const placementKey = (r: StoredRow) => k(r.adType, r.campaignId ?? r.campaignName, r.placement);

/** Is this text an ASIN (a product search / product target)? */
export const isAsin = (s: string | null | undefined) => !!s && /^b0[0-9a-z]{8}$/i.test(s.trim());

/** Median of a list (for "few impressions compared with the account's other targets"). */
export function median(ns: number[]): number {
  if (!ns.length) return 0;
  const s = [...ns].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
