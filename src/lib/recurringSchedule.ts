/**
 * When a recurring task is due. Pure rules (no database), so they are easy to test and can be shown on screen.
 *
 *  - DAILY: every working day, Monday to Saturday.
 *  - WEEKLY: the chosen weekdays.
 *  - MONTHLY: one day of the month; if that day is a Sunday or a company holiday it moves to the next working day.
 *  - Nothing is made on a company holiday, before the start date or after the end date.
 */
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface Schedule {
  frequency:  Frequency;
  weekdays:   number[];        // 0 Sunday .. 6 Saturday
  dayOfMonth: number | null;   // 1-31
  startDate:  string;          // yyyy-MM-dd
  endDate:    string | null;
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DAY = 24 * 3600e3;
const at = (key: string) => new Date(`${key}T12:00:00Z`);
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
export const weekdayOf = (key: string) => at(key).getUTCDay();
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Today's date in India as yyyy-MM-dd. */
export const istDayKey = (d: Date = new Date()) => keyOf(new Date(d.getTime() + 5.5 * 3600e3));

export function occursOn(s: Schedule, day: string, isHoliday: (key: string) => boolean): boolean {
  if (day < s.startDate) return false;
  if (s.endDate && day > s.endDate) return false;
  if (isHoliday(day)) return false;

  const wd = weekdayOf(day);
  if (s.frequency === 'DAILY')  return wd !== 0;
  if (s.frequency === 'WEEKLY') return s.weekdays.includes(wd);

  // MONTHLY: the chosen day (the last day of a short month), moved forward past Sundays and holidays
  const [y, m] = day.split('-').map(Number);
  const target = Math.min(s.dayOfMonth ?? 1, daysInMonth(y, m));
  let cursor = at(`${y}-${String(m).padStart(2, '0')}-${String(target).padStart(2, '0')}`);
  for (let i = 0; i < 10 && (cursor.getUTCDay() === 0 || isHoliday(keyOf(cursor))); i++) cursor = new Date(cursor.getTime() + DAY);
  return keyOf(cursor) === day;
}

const ordinal = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;

/** "Every working day (Mon to Sat)" */
export function scheduleText(s: Pick<Schedule, 'frequency' | 'weekdays' | 'dayOfMonth'>): string {
  if (s.frequency === 'DAILY')  return 'Every working day (Mon to Sat)';
  if (s.frequency === 'WEEKLY') return `Every ${[...s.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_NAMES[d]).join(', ') || '—'}`;
  return `Monthly, on the ${ordinal(s.dayOfMonth ?? 1)}`;
}

/** "22 Oct" for the task title, so each day's task is told apart at a glance. */
export function shortDay(key: string): string {
  return `${Number(key.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(key.slice(5, 7)) - 1]}`;
}

/** The id that guarantees one task per template per day. */
export const runId = (templateId: string, day: string) => `${templateId}:${day}`;

/** The reason written on a day's run when no new task was made because the last one is still open. */
export const SKIP_OPEN_TEXT = 'is still open';
export const skipOpenReason = (humanId: string) => `the previous one (${humanId}) ${SKIP_OPEN_TEXT}`;

/**
 * How many days a recurring task has been waiting: the day it was made for plus every day since that was
 * skipped because it was still open. One card, one count, no pile of copies.
 */
export const daysWaiting = (skippedSince: number) => skippedSince + 1;

/** "Not done for 3 days", or null on the first day, when nothing is late yet. */
export const waitingLabel = (skippedSince: number | null | undefined): string | null =>
  skippedSince && skippedSince > 0 ? `Not done for ${daysWaiting(skippedSince)} days` : null;
