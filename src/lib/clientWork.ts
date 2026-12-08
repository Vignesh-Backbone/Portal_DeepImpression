/**
 * The record of what Backbone did for a client and what it was worth. No database here, so it can be tested on its own.
 *
 * An entry is one piece of work in words the client can read. It has a result: money saved, extra sales, ads improved,
 * or work that kept things running (no amount). The client sees it only once the account lead or an admin approved it.
 */
import { z } from 'zod';

export const TEAMS = { ACCOUNT: 'Account management', OPERATIONS: 'Operations', CREATIVE: 'Creative', WAREHOUSE: 'Warehouse' } as const;
export type Team = keyof typeof TEAMS;

export const KINDS = { MONEY_SAVED: 'Money saved', EXTRA_SALES: 'Extra sales', ADS_IMPROVED: 'Ads improved', KEPT_RUNNING: 'Kept things running' } as const;
export type Kind = keyof typeof KINDS;

/** The jobs each team does for a brand. The last of each list is the catch-all. */
export const JOBS: Record<Team, string[]> = {
  ACCOUNT: ['Ad campaigns built or reworked', 'Deals and promotions run', 'Pricing changes', 'Reviews and plans with the brand', 'Reports and analysis', 'Other account work'],
  OPERATIONS: ['Listings created or fixed', 'Shipments planned and booked', 'Seller support cases', 'Claims and reimbursements', 'Payment and fee reconciliation', 'Catalogue and compliance', 'Other operations work'],
  CREATIVE: ['Product images', 'A+ pages and brand store', 'Videos', 'Ad creatives', 'Other creative work'],
  WAREHOUSE: ['Stock received', 'Orders dispatched', 'Returns handled', 'Stock counts', 'Other warehouse work'],
};

export const CURRENCIES = ['INR', 'AED', 'SAR', 'USD'] as const;

/** The team a person's work falls under, from their department. */
export function teamOf(department: string | null | undefined): Team {
  const d = (department ?? '').toLowerCase();
  return d.includes('operation') ? 'OPERATIONS' : d.includes('creative') || d.includes('design') ? 'CREATIVE' : d.includes('warehouse') ? 'WAREHOUSE' : 'ACCOUNT';
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the day the work was done.');

export const workSchema = z.object({
  date: day,
  title: z.string().trim().min(5, 'Say what was done, in words the brand will understand.').max(200),
  team: z.enum(['ACCOUNT', 'OPERATIONS', 'CREATIVE', 'WAREHOUSE']),
  job: z.string().trim().min(2).max(60),
  count: z.number().int().min(1).max(100000).default(1),
  minutes: z.number().int().min(1).max(60000).nullable().optional(),
  kind: z.enum(['MONEY_SAVED', 'EXTRA_SALES', 'ADS_IMPROVED', 'KEPT_RUNNING']),
  amount: z.number().min(0).max(1e11).nullable().optional(),
  currency: z.enum(CURRENCIES).default('INR'),
  how: z.string().trim().max(300).nullable().optional(),
  proofUrl: z.string().trim().url('The proof link must be a full web address.').max(600).refine((u) => /^https:\/\//i.test(u), 'The proof link must start with https://').nullable().optional(),
  doneById: z.string().min(1).optional(),
  taskId: z.string().min(1).nullable().optional(),
}).superRefine((v, ctx) => {
  if (!JOBS[v.team].includes(v.job)) ctx.addIssue({ code: 'custom', message: 'Pick the kind of job from the list.', path: ['job'] });
  if (v.date > new Date(Date.now() + 86400000).toISOString().slice(0, 10)) ctx.addIssue({ code: 'custom', message: 'The day cannot be in the future.', path: ['date'] });
  // an amount shown to a brand must say where it came from
  if (v.amount != null && v.amount > 0 && !(v.how && v.how.length >= 5)) ctx.addIssue({ code: 'custom', message: 'Say how the amount was worked out.', path: ['how'] });
});
export type WorkInput = z.infer<typeof workSchema>;

export interface WorkEntry {
  id: string; date: string; title: string; team: string; job: string; count: number; minutes: number | null;
  kind: string; amount: number | null; currency: string; how: string | null; proofUrl: string | null; doneByName: string;
}

export interface WorkMonth { month: string; saved: number; sales: number; entries: WorkEntry[] }
export interface WorkSummary {
  currency: string;
  /** Entries in another currency than the main one are listed but left out of the totals. */
  otherCurrency: number;
  saved: number; sales: number; adsImproved: number; jobs: number; minutes: number; people: number; since: string | null;
  teams: { team: Team; label: string; jobs: { job: string; count: number }[] }[];
  months: WorkMonth[];
}

/** Totals, the count of each job by team, and the history newest first. */
export function summarise(entries: WorkEntry[]): WorkSummary {
  const byCur = new Map<string, number>();
  for (const e of entries) byCur.set(e.currency, (byCur.get(e.currency) ?? 0) + 1);
  const currency = [...byCur.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'INR';
  const worth = (e: WorkEntry, kind: Kind) => (e.kind === kind && e.currency === currency ? e.amount ?? 0 : 0);
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const months: WorkMonth[] = [];
  for (const e of sorted) {
    const m = e.date.slice(0, 7);
    let row = months[months.length - 1];
    if (!row || row.month !== m) { row = { month: m, saved: 0, sales: 0, entries: [] }; months.push(row); }
    row.entries.push(e); row.saved += worth(e, 'MONEY_SAVED'); row.sales += worth(e, 'EXTRA_SALES');
  }
  const teams = (Object.keys(TEAMS) as Team[]).map((team) => {
    const mine = entries.filter((e) => e.team === team), counts = new Map<string, number>();
    for (const e of mine) counts.set(e.job, (counts.get(e.job) ?? 0) + e.count);
    return { team, label: TEAMS[team], jobs: [...counts.entries()].map(([job, count]) => ({ job, count })).sort((a, b) => b.count - a.count) };
  }).filter((t) => t.jobs.length > 0);
  return {
    currency, otherCurrency: entries.filter((e) => e.currency !== currency && (e.amount ?? 0) > 0).length,
    saved: months.reduce((n, m) => n + m.saved, 0), sales: months.reduce((n, m) => n + m.sales, 0),
    adsImproved: entries.filter((e) => e.kind === 'ADS_IMPROVED').length,
    jobs: entries.reduce((n, e) => n + e.count, 0), minutes: entries.reduce((n, e) => n + (e.minutes ?? 0), 0),
    people: new Set(entries.map((e) => e.doneByName)).size, since: sorted[sorted.length - 1]?.date ?? null,
    teams, months,
  };
}

export const money = (n: number, currency: string) => {
  const v = Math.round(n);
  return currency === 'INR' ? `₹${v.toLocaleString('en-IN')}` : `${currency} ${v.toLocaleString('en-US')}`;
};
export const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 6) / 10} hours`);
export const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
