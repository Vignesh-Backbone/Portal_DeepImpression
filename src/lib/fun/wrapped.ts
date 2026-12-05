/** Pure helpers for "Backbone Dungeon Wrapped": periods, favourites and the work personality. */
import { addDays, istDayKey } from './home';

export type WrappedPeriod = 'month' | 'year';

/**
 * month = last calendar month. year = this financial year so far (April to today);
 * in the first two weeks of April it is the whole year that just ended.
 */
export function periodRange(period: WrappedPeriod, today: string): { from: string; to: string; label: string } {
  const [y, m, d] = today.split('-').map(Number);
  if (period === 'month') {
    const firstThis = `${y}-${String(m).padStart(2, '0')}-01`;
    const to = addDays(firstThis, -1);
    const from = `${to.slice(0, 7)}-01`;
    const label = new Date(`${from}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { from, to, label };
  }
  const fyStartYear = m >= 4 ? y : y - 1;
  const justEnded = m === 4 && d <= 14;
  const startYear = justEnded ? fyStartYear - 1 : fyStartYear;
  const from = `${startYear}-04-01`;
  const to = justEnded ? `${startYear + 1}-03-31` : today;
  return { from, to, label: `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}${justEnded ? '' : ' so far'}` };
}

/** The most common value and how often it appeared. */
export function mode<T>(values: T[]): { value: T; count: number } | null {
  const counts = new Map<T, number>();
  let best: { value: T; count: number } | null = null;
  for (const v of values) {
    const c = (counts.get(v) ?? 0) + 1;
    counts.set(v, c);
    if (!best || c > best.count) best = { value: v, count: c };
  }
  return best;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** IST hour (0-23) of a moment. */
export function istHour(d: Date): number {
  return new Date(d.getTime() + 330 * 60_000).getUTCHours();
}

export function hourLabel(h: number): string {
  const suffix = h < 12 ? 'am' : 'pm';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh} ${suffix}`;
}

export interface Personality { name: string; line: string }

/** A friendly label from the shape of the work, never a ranking. */
export function personality(s: { finished: number; onTimePct: number | null; reviewed: number; comments: number; clients: number }): Personality {
  if (s.finished === 0 && s.comments === 0) return { name: 'The Fresh Start', line: 'Every story starts somewhere. Next month is yours.' };
  if (s.reviewed >= Math.max(5, s.finished)) return { name: 'The Gatekeeper', line: 'Nothing leaves without your eye on it.' };
  if (s.onTimePct !== null && s.onTimePct >= 85 && s.finished >= 5) return { name: 'The Reliable One', line: 'Deadlines are promises, and you keep them.' };
  if (s.comments >= s.finished * 2 && s.comments >= 10) return { name: 'The Connector', line: 'You keep the team talking and moving.' };
  if (s.clients >= 4) return { name: 'The All-Rounder', line: 'Many clients, one steady pair of hands.' };
  if (s.finished >= 20) return { name: 'The Closer', line: 'You finish what others start.' };
  return { name: 'The Steady Builder', line: 'Brick by brick, it all adds up.' };
}

/** yyyy-MM-dd of a finish, in India. */
export const dayOf = (d: Date) => istDayKey(d);
