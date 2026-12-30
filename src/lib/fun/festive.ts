/**
 * The year-end season on Desk: the countdown to the new year, each person's resolutions and what the team
 * wants from Backbone next year. Everything here is plain logic (no database), shared by the pages and the routes.
 *
 * Days are India days. The season runs 20 December to 31 January:
 *   20–23 Dec  countdown        24–26 Dec  christmas        27–31 Dec  countdown
 *   1–7 Jan    newyear          8–31 Jan   afterglow (the banner shrinks to one line)
 * Snow is switched off (Vineeth, 30 Dec 2026): `snow` is always false, so neither the snow nor its header button shows.
 */
import { istDayKey } from './home';

export type FestivePhase = 'christmas' | 'countdown' | 'newyear' | 'afterglow';

export interface Festive {
  phase: FestivePhase;
  /** The year being welcomed: 2027 through December 2026 and January 2027. */
  year: number;
  /** Always false: the snowfall is switched off. */
  snow: boolean;
  /** Midnight in India on 1 January of `year`. */
  newYearAt: Date;
}

/** The year the resolutions belong to: next year during December, this year otherwise. */
export function festiveYear(now: Date): number {
  const key = istDayKey(now);
  const y = Number(key.slice(0, 4));
  return key.slice(5, 7) === '12' ? y + 1 : y;
}

/** Midnight in India at the start of 1 January. */
export function newYearMoment(year: number): Date {
  return new Date(`${year}-01-01T00:00:00+05:30`);
}

/** What the season looks like right now, or null outside it. */
export function festiveState(now: Date): Festive | null {
  const key = istDayKey(now);
  const month = Number(key.slice(5, 7));
  const day = Number(key.slice(8, 10));
  let phase: FestivePhase | null = null;
  if (month === 12 && day >= 20) phase = day >= 24 && day <= 26 ? 'christmas' : 'countdown';
  else if (month === 1) phase = day <= 7 ? 'newyear' : 'afterglow';
  if (!phase) return null;
  const year = festiveYear(now);
  return { phase, year, snow: false, newYearAt: newYearMoment(year) };
}

/** Time left, split for the countdown tiles. Never negative. */
export function countdownParts(msLeft: number): { days: number; hours: number; minutes: number; seconds: number } {
  const s = Math.max(0, Math.floor(msLeft / 1000));
  return { days: Math.floor(s / 86_400), hours: Math.floor((s % 86_400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

/** 1 on 1 January, 2 on 2 January… in India. */
export function dayOfYear(now: Date): number {
  const key = istDayKey(now);
  return Math.round((Date.parse(`${key}T00:00:00Z`) - Date.parse(`${key.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000) + 1;
}

// ── Resolutions ────────────────────────────────────────────────────────────────
// One row per person per year in FunEntry (key `res:<year>`), its text holding the list as JSON.

export const MAX_RESOLUTIONS = 5;
export const RESOLUTION_MAX = 140;

export interface Resolution {
  text: string;
  /** Shown on the team wall. Off = only the person sees it. */
  shared: boolean;
  /** Ticked off during the year. */
  done: boolean;
}

export const resolutionKey = (year: number) => `res:${year}`;

/** Trim, drop blanks, cap the length and the count. */
export function cleanResolutions(items: { text: string; shared?: boolean; done?: boolean }[]): Resolution[] {
  return items
    .map((r) => ({ text: r.text.replace(/\s+/g, ' ').trim().slice(0, RESOLUTION_MAX), shared: r.shared !== false, done: r.done === true }))
    .filter((r) => r.text)
    .slice(0, MAX_RESOLUTIONS);
}

export function packResolutions(items: Resolution[]): string {
  return JSON.stringify(items.map((r) => ({ t: r.text, s: r.shared ? 1 : 0, d: r.done ? 1 : 0 })));
}

/** Reads a stored list. Anything unreadable is an empty list, never an error on the page. */
export function unpackResolutions(text: string | null | undefined): Resolution[] {
  if (!text) return [];
  try {
    const raw = JSON.parse(text) as unknown;
    if (!Array.isArray(raw)) return [];
    return cleanResolutions(raw.flatMap((r) => {
      const o = r as { t?: unknown; s?: unknown; d?: unknown };
      return typeof o?.t === 'string' ? [{ text: o.t, shared: o.s !== 0, done: o.d === 1 }] : [];
    }));
  } catch {
    return [];
  }
}

export const RESOLUTION_IDEAS = [
  'Learn one new marketplace end to end',
  'Finish every task before its due date',
  'Read 12 books',
  'Walk 8,000 steps a day',
  'Take every leave I earn',
  'Save a fixed amount every month',
  'Get one certification',
  'Teach the team something each quarter',
];

// ── What the team wants from Backbone next year ────────────────────────────────
// One FunEntry row per note (key `sug:<year>`): `choice` is the area, `userId` is ANON for a note sent without a name.

export const SUGGESTION_MAX = 600;
export const SUGGESTIONS_PER_PERSON = 10;
export const ANON = 'anon';
export const suggestionKey = (year: number) => `sug:${year}`;

export const SUGGESTION_AREAS = [
  'Work and tools',
  'Learning and growth',
  'Pay and benefits',
  'Team and culture',
  'Clients and business',
  'Anything else',
] as const;
