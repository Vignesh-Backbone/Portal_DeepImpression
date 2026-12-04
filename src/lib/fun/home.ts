/**
 * Pure helpers for the Home "fun layer": IST day keys, the private streak,
 * Pixel the team pet, and the weekly this-or-that question.
 * Nothing here touches the database, so it is easy to test.
 */

const IST_OFFSET_MS = 330 * 60_000;

/** yyyy-MM-dd of the moment in India. */
export function istDayKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Shift a yyyy-MM-dd key by whole days. */
export function addDays(key: string, days: number): string {
  const t = Date.parse(`${key}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday for a yyyy-MM-dd key. */
export function weekday(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

/** Monday (yyyy-MM-dd) of the week that contains `key`. */
export function mondayOf(key: string): string {
  return addDays(key, -((weekday(key) + 6) % 7));
}

/** Start of an IST day as a real instant. */
export function istStart(key: string): Date {
  return new Date(Date.parse(`${key}T00:00:00Z`) - IST_OFFSET_MS);
}

/** Every IST day key from `from` to `to` (inclusive), in order. */
export function daysBetween(from: string, to: string, cap = 400): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < cap; d = addDays(d, 1), i++) out.push(d);
  return out;
}

/**
 * Working days in a row with at least one finished task, counting back from today.
 * Sundays, holidays and approved leave are skipped (they never break the streak),
 * and today only adds to it — not finishing anything yet today does not break it.
 */
export function computeStreak(done: Set<string>, off: Set<string>, today: string, maxDays = 180): number {
  let streak = done.has(today) ? 1 : 0;
  let d = today;
  for (let i = 1; i < maxDays; i++) {
    d = addDays(d, -1);
    if (done.has(d)) streak++;
    else if (weekday(d) === 0 || off.has(d)) continue;
    else break;
  }
  return streak;
}

export type DayState = 'done' | 'off' | 'missed' | 'today' | 'ahead';

/** Monday to Saturday of this week, for the little streak strip. */
export function weekStrip(done: Set<string>, off: Set<string>, today: string): { day: string; state: DayState }[] {
  const mon = mondayOf(today);
  return Array.from({ length: 6 }, (_, i) => {
    const day = addDays(mon, i);
    let state: DayState;
    if (done.has(day)) state = 'done';
    else if (off.has(day)) state = 'off';
    else if (day === today) state = 'today';
    else if (day > today) state = 'ahead';
    else state = 'missed';
    return { day, state };
  });
}

export const PIXEL_STAGES = ['Egg', 'Baby', 'Teen', 'Grown-up'] as const;

/** The weekly goal: a little above the average of recent weeks, never below 10. */
export function weeklyGoal(previousWeeks: number[]): number {
  const avg = previousWeeks.length ? previousWeeks.reduce((a, b) => a + b, 0) / previousWeeks.length : 0;
  return Math.max(10, Math.ceil(avg * 1.1));
}

/** 1 Egg (<25%), 2 Baby (<60%), 3 Teen (<100%), 4 Grown-up (goal hit). */
export function pixelLevel(closed: number, goal: number): 1 | 2 | 3 | 4 {
  const r = goal > 0 ? closed / goal : 0;
  return r >= 1 ? 4 : r >= 0.6 ? 3 : r >= 0.25 ? 2 : 1;
}

/** Pixel gets sleepy when the team has this many overdue tasks or more. */
export const SLEEPY_AT = 3;

export const THIS_OR_THAT: [string, string][] = [
  ['Chai', 'Coffee'], ['Reels', 'Carousels'], ['Morning person', 'Night owl'], ['Biryani', 'Dosa'],
  ['Work from home', 'Office day'], ['Figma', 'Canva'], ['Dark mode', 'Light mode'], ['Mountains', 'Beach'],
  ['Calls', 'Chats'], ['Cricket', 'Football'], ['Notion', 'Paper notebook'], ['Lo-fi', 'Silence'],
  ['Long video', 'Short video'], ['Idli', 'Poha'], ['Meetings at 10', 'Meetings at 4'], ['Emoji', 'GIF'],
  ['Instagram', 'LinkedIn'], ['Sweet', 'Spicy'], ['Plan everything', 'Wing it'], ['Cat', 'Dog'],
  ['Rain', 'Sunshine'], ['Movies', 'Series'], ['Headphones', 'Speakers'], ['Early lunch', 'Late lunch'],
];

/** The same question all week, a new one every Monday. */
export function questionForWeek(monday: string): { a: string; b: string } {
  const weeks = Math.floor(Date.parse(`${monday}T00:00:00Z`) / (7 * 86_400_000));
  const [a, b] = THIS_OR_THAT[((weeks % THIS_OR_THAT.length) + THIS_OR_THAT.length) % THIS_OR_THAT.length];
  return { a, b };
}

/** When a task counts as finished: done, or closed without a done step. */
export function finishedAt(t: { doneAt: Date | null; closedAt: Date | null }): Date | null {
  return t.doneAt ?? t.closedAt ?? null;
}
