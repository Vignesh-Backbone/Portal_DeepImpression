// Work-from-home requests and changes to an approved leave. Pure rules (no database), so they are easy to test and
// shared by the API and the screens. Days are plain "yyyy-MM-dd" strings: the calendar day in India.

export type ChangeKind = 'TO_WFH' | 'CANCEL_DAYS' | 'CHANGE_DATES';

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  TO_WFH: 'Work from home instead',
  CANCEL_DAYS: 'Cancel these leave days',
  CHANGE_DATES: 'Move the leave to new dates',
};

export interface KeyRange { from: string; to: string }

export const MAX_WFH_DAYS = 31;
const MAX_LEAVE_CHANGE_DAYS = 90;
const DAY = 86_400_000;

export const isDayKey = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Saturdays are work from home for everyone (Vineeth, 16 Dec 2026): a working day, with no request needed. */
export const isHomeDay = (key: string): boolean => new Date(`${key}T00:00:00Z`).getUTCDay() === 6;

/** Today's calendar day in India (IST = UTC+5:30). */
export const todayKeyIST = (now: Date = new Date()): string => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export const addDays = (key: string, n: number): string => new Date(new Date(`${key}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

/** Calendar days from `from` to `to`, both counted. */
export const spanDays = (r: KeyRange): number => Math.round((new Date(`${r.to}T00:00:00Z`).getTime() - new Date(`${r.from}T00:00:00Z`).getTime()) / DAY) + 1;

export const overlaps = (a: KeyRange, b: KeyRange): boolean => a.from <= b.to && b.from <= a.to;
export const contains = (outer: KeyRange, inner: KeyRange): boolean => inner.from >= outer.from && inner.to <= outer.to;

/** A new work-from-home request: today or later, in order, and not longer than a month. */
export function checkWfhRequest(range: KeyRange, todayKey: string): string | null {
  if (!isDayKey(range.from) || !isDayKey(range.to)) return 'Choose the dates.';
  if (range.to < range.from) return 'The end date must be on or after the start date.';
  if (range.from < todayKey) return 'Work from home can only be requested for today or later days.';
  if (range.from === range.to && isHomeDay(range.from)) return 'Saturdays are already work from home for everyone, so no request is needed.';
  if (spanDays(range) > MAX_WFH_DAYS) return `Ask for at most ${MAX_WFH_DAYS} days at a time.`;
  return null;
}

/**
 * Changing an approved leave. Only today and later days can be changed (earlier days are already counted in
 * attendance and pay). "Move to new dates" is for a leave that has not started yet; once it has started, release or
 * switch the days that are still ahead.
 */
export function checkLeaveChange(kind: ChangeKind, leave: KeyRange, range: KeyRange, todayKey: string): string | null {
  if (!isDayKey(range.from) || !isDayKey(range.to)) return 'Choose the dates.';
  if (range.to < range.from) return 'The end date must be on or after the start date.';
  if (range.from < todayKey) return 'Only today and later days can be changed.';
  if (kind === 'CHANGE_DATES') {
    if (leave.from < todayKey) return 'This leave has already started. Switch or cancel the days still ahead instead.';
    if (range.from === leave.from && range.to === leave.to) return 'Those are the same dates as now.';
    if (spanDays(range) > MAX_LEAVE_CHANGE_DAYS) return 'That is too long a leave.';
    return null;
  }
  if (!contains(leave, range)) return 'Pick days that are inside this leave.';
  return null;
}

/** What is left of a leave when `released` days are taken out of it: up to two pieces (before and after). */
export function remainingParts(leave: KeyRange, released: KeyRange): KeyRange[] {
  const parts: KeyRange[] = [];
  if (released.from > leave.from) parts.push({ from: leave.from, to: addDays(released.from, -1) });
  if (released.to < leave.to) parts.push({ from: addDays(released.to, 1), to: leave.to });
  return parts;
}

/** Mon-Sat days in a range that are not company holidays (the same counting the leave approval uses). */
export function workingDaysIn(range: KeyRange, holidays: ReadonlySet<string> = new Set()): number {
  let n = 0;
  for (let k = range.from; k <= range.to; k = addDays(k, 1)) {
    const dow = new Date(`${k}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && !holidays.has(k)) n++;
  }
  return n;
}
