/**
 * Badges that mean something: each one is earned from real work in the portal,
 * in three tiers (bronze, silver, gold). Pure definitions + tier maths, no database.
 */

export type BadgeId = 'finisher' | 'onTime' | 'reviewer' | 'clientHero' | 'dealCloser' | 'adPro' | 'social';
export type Unit = 'n' | 'inr';

export interface BadgeDef {
  id:     BadgeId;
  emoji:  string;
  name:   string;
  /** What is counted, in plain words. */
  rule:   string;
  tiers:  [number, number, number];
  unit:   Unit;
  /** Where the number comes from, shown when someone taps the badge. */
  source: string;
  tone:   string;
}

export const BADGES: BadgeDef[] = [
  { id: 'adPro',      emoji: '🎯', name: 'Ad Pro Manager',      rule: 'Meta ad spend managed for your clients', tiers: [100_000, 500_000, 1_000_000], unit: 'inr', source: 'Meta Ads, for clients you lead',              tone: 'from-blue-500 to-indigo-600' },
  { id: 'social',     emoji: '📣', name: 'Social Media Expert', rule: 'Likes and reactions on your clients’ ads', tiers: [1_000, 5_000, 10_000],   unit: 'n',   source: 'Meta Ads reactions and page likes, for clients you lead', tone: 'from-pink-500 to-rose-600' },
  { id: 'clientHero', emoji: '🤝', name: 'Client Hero',         rule: 'Active clients you have led for 12+ months', tiers: [1, 3, 5],             unit: 'n',   source: 'Clients where you are the account lead',        tone: 'from-emerald-500 to-teal-600' },
  { id: 'dealCloser', emoji: '🧲', name: 'Deal Closer',         rule: 'Sales leads you won',                     tiers: [1, 5, 15],             unit: 'n',   source: 'Sales Funnel leads you own',                    tone: 'from-amber-500 to-orange-600' },
  { id: 'onTime',     emoji: '⏱️', name: 'Deadline Ninja',      rule: 'Tasks finished on or before the due date', tiers: [10, 50, 100],          unit: 'n',   source: 'Your tasks that had a due date',                tone: 'from-violet-500 to-purple-600' },
  { id: 'finisher',   emoji: '✅', name: 'Finisher',            rule: 'Tasks you finished',                       tiers: [25, 100, 250],         unit: 'n',   source: 'Tasks assigned to you or marked done by you',   tone: 'from-cyan-500 to-blue-600' },
  { id: 'reviewer',   emoji: '🛡️', name: 'Quality Gate',        rule: 'Teammates’ tasks you reviewed and closed', tiers: [10, 50, 150],          unit: 'n',   source: 'Tasks you closed that were assigned to someone else', tone: 'from-slate-500 to-zinc-700' },
];

export const TIER_NAMES = ['Not yet', 'Bronze', 'Silver', 'Gold'] as const;

/** 0 = not earned, 1 bronze, 2 silver, 3 gold. */
export function tierOf(value: number, tiers: readonly number[]): 0 | 1 | 2 | 3 {
  return tiers.filter((t) => value >= t).length as 0 | 1 | 2 | 3;
}

export interface BadgeProgress {
  id: BadgeId; value: number; tier: 0 | 1 | 2 | 3;
  /** The next threshold, or null at gold. */
  next: number | null;
  /** 0-100 towards the next tier (100 at gold). */
  pct: number;
}

export function progressOf(value: number, tiers: readonly number[]): Omit<BadgeProgress, 'id'> {
  const tier = tierOf(value, tiers);
  const next = tier < 3 ? tiers[tier] : null;
  const prev = tier === 0 ? 0 : tiers[tier - 1];
  const pct = next === null ? 100 : Math.max(0, Math.min(100, Math.round(((value - prev) / (next - prev)) * 100)));
  return { value, tier, next, pct };
}

/** ₹10L, ₹2.5L, 7.4K, 312 — short, readable numbers. */
export function shortNumber(v: number, unit: Unit): string {
  const n = Math.round(v);
  if (unit === 'inr') {
    if (n >= 10_000_000) return `₹${trim(n / 10_000_000)}Cr`;
    if (n >= 100_000) return `₹${trim(n / 100_000)}L`;
    if (n >= 1_000) return `₹${trim(n / 1_000)}K`;
    return `₹${n}`;
  }
  return n >= 1_000 ? `${trim(n / 1_000)}K` : String(n);
}
const trim = (x: number) => (Math.round(x * 10) / 10).toString();

/** The earned badges, best first (gold before silver, then by list order) — for ID-card charms. */
export function topEarned(list: BadgeProgress[], max = 3): BadgeProgress[] {
  const order = new Map(BADGES.map((b, i) => [b.id, i]));
  return list.filter((b) => b.tier > 0).sort((a, b) => b.tier - a.tier || (order.get(a.id)! - order.get(b.id)!)).slice(0, max);
}
