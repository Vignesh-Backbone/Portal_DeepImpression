/**
 * The Task Scoreboard: per person, how much of what was due got done, how much was done on time, and who leads.
 * Pure, so it can be tested. Days are India-time calendar days ("yyyy-MM-dd").
 *
 *   Owners of a task: the assignee plus everyone sharing it (a "together" part); people only offered it do not count.
 *   Finished: DONE, CLOSED (or the legacy VERIFIED).
 *   Completed at: when it last moved to a finished status (from the task history); else doneAt / closedAt / updatedAt.
 *   Completion %: of the tasks due in a span, the share finished now.
 *   On time: finished on or before the day it was due. Tasks with no due date are left out of the on-time %.
 */
import { dayKey } from '@/lib/taskGrid';

/** Never ranked or listed on the Task Scoreboard or the Top performers wall: Vineeth (the founder), Anju (COO)
 *  and Prejith (Adviser).
 *  Vineeth, 14 Dec 2026: "no need to add vineeth in any leader dashboards for task completion and updation";
 *  23 Dec 2026: "lets remove Anju also from the Task score card" and "remove Prejith also from the Task scoreboard".
 *  Tasks they share still count for the others on them. */
export const NOT_RANKED: ReadonlySet<string> = new Set([
  'cmx9vaffz0000qt851pq2qa1v', // Vineeth T A
  'c493nlazeaubf233ra73l5a5o', // Anju Nair
  'cmxfm3hf80001iz2wm4l2cweo', // Prejith Narayan
]);

export const FINISHED = ['DONE', 'CLOSED', 'VERIFIED'] as const;
const FINISHED_SET = new Set<string>(FINISHED);
export const isFinished = (status: string) => FINISHED_SET.has(status);

export interface ScoreTask {
  id: string;
  status: string;
  dueDate: Date | string | null;
  createdAt: Date | string;
  completedAt: Date | string | null;
  ownerIds: string[];
  /** People on a shared task who finished their own part: an open task is not unfinished or overdue for them. */
  partDoneIds?: string[];
}
export interface ScorePerson { id: string; name: string; avatarUrl: string | null }
export interface PersonScore extends ScorePerson {
  due: number;            // due in the period
  dueDone: number;        // of those, finished
  completionPct: number | null;
  completed: number;      // finished in the period (any due date)
  onTime: number;         // finished in the period, on or before the due day
  late: number;           // finished in the period, after the due day
  onTimePct: number | null;
  overdueOpen: number;    // still open, due before today (as of now, not the period)
  avgDaysToClose: number | null;
  rank: number;           // 0 = nothing due, finished or overdue, so not ranked
  leading: boolean;
}
export interface DayCell { day: string; due: number; done: number; pct: number | null; completed: number }

/** The assignee plus the people sharing the task; an offer nobody took yet counts for nobody but the assignee. */
export function ownersOf(t: { assigneeId: string | null; participants?: { userId: string; kind?: string | null }[] }): string[] {
  const ids = new Set<string>();
  if (t.assigneeId) ids.add(t.assigneeId);
  for (const p of t.participants ?? []) if (p.kind !== 'OFFEREE') ids.add(p.userId);
  return [...ids];
}

/** Who finished their own part of a shared task. */
export const partDoneOf = (t: { participants?: { userId: string; partDone?: boolean | null }[] }): string[] => (t.participants ?? []).filter((p) => p.partDone).map((p) => p.userId);

/**
 * When a task was finished: the first move to a finished status after the last time it was open again.
 * So Done then Closed counts the Done; Done, reopened, Done again counts the second Done.
 */
export function finishedAtFrom(
  events: { at: Date | string; status: string }[],
  fallback: Date | string | null,
): Date | null {
  let at: Date | null = null;
  for (const e of [...events].sort((a, b) => +new Date(a.at) - +new Date(b.at))) {
    if (!isFinished(e.status)) at = null;
    else if (!at) at = new Date(e.at);
  }
  return at ?? (fallback ? new Date(fallback) : null);
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);
const inSpan = (k: string, from: string, to: string) => k >= from && k <= to;

/** Did it finish on or before its due day? null when there is no due date or it is not finished. */
export function wasOnTime(t: Pick<ScoreTask, 'dueDate' | 'completedAt' | 'status'>): boolean | null {
  if (!t.dueDate || !t.completedAt || !isFinished(t.status)) return null;
  return dayKey(t.completedAt) <= dayKey(t.dueDate);
}

/** Rank: most finished on time, then best on-time %, then most finished, then fewest overdue, then name. */
export function rankScores<T extends Omit<PersonScore, 'rank' | 'leading'>>(rows: T[]): (T & { rank: number; leading: boolean })[] {
  const idle = (r: T) => !r.due && !r.completed && !r.overdueOpen;
  const sorted = [...rows].sort((a, b) =>
    Number(idle(a)) - Number(idle(b))
    || b.onTime - a.onTime
    || (b.onTimePct ?? -1) - (a.onTimePct ?? -1)
    || b.completed - a.completed
    || a.overdueOpen - b.overdueOpen
    || a.name.localeCompare(b.name));
  let rank = 0, prevKey = '';
  return sorted.map((r, i) => {
    if (idle(r)) return { ...r, rank: 0, leading: false };
    const key = `${r.onTime}|${r.onTimePct}|${r.completed}|${r.overdueOpen}`;
    if (key !== prevKey) { rank = i + 1; prevKey = key; }
    return { ...r, rank, leading: rank <= 3 && r.onTime > 0 };
  });
}

export function scorePeople(
  tasks: ScoreTask[],
  people: ScorePerson[],
  opts: { from: string; to: string; today: string },
): PersonScore[] {
  const rows = new Map(people.map((p) => [p.id, {
    ...p, due: 0, dueDone: 0, completed: 0, onTime: 0, late: 0, overdueOpen: 0, closeDays: 0, closeCount: 0,
  }]));
  for (const t of tasks) {
    const finished = isFinished(t.status);
    const dueK = t.dueDate ? dayKey(t.dueDate) : null;
    const doneK = finished && t.completedAt ? dayKey(t.completedAt) : null;
    const onTime = wasOnTime(t);
    for (const id of t.ownerIds) {
      const r = rows.get(id);
      if (!r) continue;
      const mine = finished || !!t.partDoneIds?.includes(id);
      if (dueK && inSpan(dueK, opts.from, opts.to)) { r.due++; if (mine) r.dueDone++; }
      if (doneK && inSpan(doneK, opts.from, opts.to)) {
        r.completed++;
        if (onTime === true) r.onTime++;
        else if (onTime === false) r.late++;
        const days = (+new Date(t.completedAt!) - +new Date(t.createdAt)) / 86400e3;
        if (days >= 0) { r.closeDays += days; r.closeCount++; }
      }
      if (!mine && dueK && dueK < opts.today) r.overdueOpen++;
    }
  }
  return rankScores([...rows.values()].map(({ closeDays, closeCount, ...r }) => ({
    ...r,
    completionPct: pct(r.dueDone, r.due),
    onTimePct: pct(r.onTime, r.onTime + r.late),
    avgDaysToClose: closeCount ? Math.round((closeDays / closeCount) * 10) / 10 : null,
  })));
}

/** For each person, one cell per day: due that day, finished of those, and how many they finished that day. */
export function dailyStrip(tasks: ScoreTask[], personIds: string[], days: string[]): Record<string, DayCell[]> {
  const want = new Set(personIds);
  const daySet = new Set(days);
  const acc = new Map<string, Map<string, { due: number; done: number; completed: number }>>();
  const cell = (pid: string, day: string) => {
    let m = acc.get(pid);
    if (!m) acc.set(pid, (m = new Map()));
    let c = m.get(day);
    if (!c) m.set(day, (c = { due: 0, done: 0, completed: 0 }));
    return c;
  };
  for (const t of tasks) {
    const finished = isFinished(t.status);
    const dueK = t.dueDate ? dayKey(t.dueDate) : null;
    const doneK = finished && t.completedAt ? dayKey(t.completedAt) : null;
    for (const id of t.ownerIds) {
      if (!want.has(id)) continue;
      if (dueK && daySet.has(dueK)) { const c = cell(id, dueK); c.due++; if (finished || t.partDoneIds?.includes(id)) c.done++; }
      if (doneK && daySet.has(doneK)) cell(id, doneK).completed++;
    }
  }
  return Object.fromEntries(personIds.map((id) => [id, days.map((day) => {
    const c = acc.get(id)?.get(day) ?? { due: 0, done: 0, completed: 0 };
    return { day, ...c, pct: pct(c.done, c.due) };
  })]));
}

/** Monday of the India-time week a day falls in. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export type Period = 'today' | 'week' | 'month' | 'custom';
export const MAX_RANGE_DAYS = 92;

/** The span of a period, as inclusive day keys. A custom range is clamped to MAX_RANGE_DAYS ending at `to`. */
export function periodRange(period: Period, today: string, custom?: { from?: string | null; to?: string | null }): { from: string; to: string } {
  if (period === 'week') return { from: weekStart(today), to: today };
  if (period === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (period === 'custom') {
    const ok = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
    let from = ok(custom?.from) ? custom!.from! : today;
    let to = ok(custom?.to) ? custom!.to! : today;
    if (from > to) [from, to] = [to, from];
    const earliest = new Date(`${to}T00:00:00Z`);
    earliest.setUTCDate(earliest.getUTCDate() - (MAX_RANGE_DAYS - 1));
    const min = earliest.toISOString().slice(0, 10);
    return { from: from < min ? min : from, to };
  }
  return { from: today, to: today };
}
