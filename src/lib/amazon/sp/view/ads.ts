// The client's view of its Amazon ads, and the list of what the Backbone team did. Pure: no database.
// The client only reads this. Every change to the ads is made by the Backbone team, never from the client's page.
import { campaignKey, groupRows, totalOf, type StoredRow } from '@/lib/amazon/aggregate';
import { withRatios, type Ratios, type Totals } from '@/lib/amazon/metrics';
import { TEAMS, type Team } from '@/lib/clientWork';
import { change, eachDay, type Range } from './shape';

export type AdLine = Totals & Ratios;
export const AD_TYPES: Record<string, string> = { SP: 'Sponsored Products', SB: 'Sponsored Brands', SD: 'Sponsored Display' };

export interface AdsSummary {
  now: AdLine; before: AdLine;
  delta: { cost: number | null; sales: number | null; orders: number | null; clicks: number | null; acos: number | null };
  days: { date: string; cost: number; sales: number }[];
  /** Some of the days are held as weekly totals (data older than about two months): the chart shows them on the Monday. */
  weekly: boolean;
  types: ({ type: string; label: string } & AdLine)[];
  campaigns: ({ name: string; type: string } & AdLine)[];
  terms: ({ term: string } & AdLine)[];
}

/** Adds the campaign rows of a period up: totals against the period before, day by day, by ad type and by campaign. */
export function adsSummary(rows: StoredRow[], prevRows: StoredRow[], terms: ({ term: string } & Totals)[], range: Pick<Range, 'from' | 'to'>): AdsSummary {
  const now = withRatios(totalOf(rows)), before = withRatios(totalOf(prevRows));
  const byDay = new Map(eachDay(range.from, range.to).map((d) => [d, { date: d, cost: 0, sales: 0 }]));
  let weekly = false;
  for (const r of rows) {
    if (r.period === 'W') weekly = true;
    const d = byDay.get(r.date) ?? byDay.get(range.from);
    if (d) { d.cost += r.cost; d.sales += r.sales; }
  }
  const types = groupRows(rows, (r) => r.adType).map((g) => ({ type: g.key, label: AD_TYPES[g.key] ?? g.key, ...withRatios(g.totals) })).sort((a, b) => b.cost - a.cost);
  const campaigns = groupRows(rows, campaignKey).map((g) => ({ name: g.first.campaignName ?? 'Campaign', type: g.first.adType, ...withRatios(g.totals) }))
    .filter((c) => c.cost > 0 || c.sales > 0 || c.impressions > 0).sort((a, b) => b.cost - a.cost || b.sales - a.sales);
  return {
    now, before, weekly, types, campaigns,
    delta: { cost: change(now.cost, before.cost), sales: change(now.sales, before.sales), orders: change(now.orders, before.orders), clicks: change(now.clicks, before.clicks), acos: now.acos != null && before.acos != null ? change(now.acos, before.acos) : null },
    days: [...byDay.values()].map((d) => ({ date: d.date, cost: Math.round(d.cost * 100) / 100, sales: Math.round(d.sales * 100) / 100 })),
    terms: terms.map((t) => ({ term: t.term, ...withRatios(t) })).sort((a, b) => b.sales - a.sales || b.orders - a.orders),
  };
}

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** An ads change the team made, in words a brand owner reads. `done` is how many of its lines Amazon accepted. */
export function plainChange(type: string, done: number): string {
  switch (type) {
    case 'bid': return `Adjusted ${s(done, 'bid')} to spend where it sells`;
    case 'budget': return `Changed the daily budget of ${s(done, 'campaign')}`;
    case 'state': return `Paused or switched on ${s(done, 'campaign or keyword', 'campaigns or keywords')}`;
    case 'negative': return `Stopped paying for ${s(done, 'search term')} that spent without selling`;
    case 'keyword': return `Added ${s(done, 'new keyword')}`;
    default: return `Made ${s(done, 'change')} to the ads`;
  }
}

/** How many lines of a change Amazon accepted; a change with no per-line results counts every line. */
export function doneLines(items: unknown): number {
  const list = Array.isArray(items) ? (items as { result?: { ok?: boolean } | null }[]) : [];
  const withResult = list.filter((i) => i?.result);
  return withResult.length ? withResult.filter((i) => i.result?.ok).length : list.length;
}

export interface FeedItem { title: string; tag: string; who: string | null; ads: boolean }
export interface FeedDay { day: string; items: FeedItem[] }
export interface FeedWork { date: string; title: string; team: string; doneByName: string }
export interface FeedChange { day: string; type: string; items: unknown; who: string | null }

/** The team's work between two days, newest day first: ads changes made through Desk first, then the work the team logged. */
export function feedOf(work: FeedWork[], changes: FeedChange[], from: string, to: string): FeedDay[] {
  const days = new Map<string, FeedItem[]>();
  const put = (day: string, item: FeedItem) => { if (day >= from && day <= to) (days.get(day) ?? days.set(day, []).get(day)!).push(item); };
  for (const c of changes) { const n = doneLines(c.items); if (n > 0) put(c.day, { title: plainChange(c.type, n), tag: 'Ads', who: c.who, ads: true }); }
  for (const w of work) put(w.date, { title: w.title, tag: TEAMS[w.team as Team] ?? w.team, who: w.doneByName || null, ads: false });
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, items]) => ({ day, items }));
}
