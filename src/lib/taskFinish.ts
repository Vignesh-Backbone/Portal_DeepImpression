import { dayKey } from '@/lib/taskGrid';
import { finishedAtFrom, isFinished } from '@/lib/taskScore';

/**
 * When and by whom a task was finished. Every place that changes a task's status adds this to its update, so the
 * Dashboard chart, streaks, Pixel, badges and the reports all count the same work.
 * Done then Closed keeps the Done date; moving it back out of Done clears it.
 */
export function finishStamp(from: string, to: string | undefined, byId: string | null, at: Date = new Date()): { doneAt?: Date | null; doneById?: string | null } {
  if (!to || isFinished(from) === isFinished(to)) return {};
  return isFinished(to) ? { doneAt: at, doneById: byId } : { doneAt: null, doneById: null };
}

/** Midnight today in India: a task is overdue only when it was due before this. Due today is not overdue. */
export function startOfTodayIST(now: Date = new Date()): Date {
  return new Date(`${dayKey(now)}T00:00:00+05:30`);
}

export interface OldFinish { status: string; assigneeId: string | null; closedAt: Date | null; closedById: string | null; updatedAt: Date }

/** The finish date of a task finished before Desk recorded it: from its history, else the closing date, else its last change. */
export function finishFromHistory(t: OldFinish, history: { at: Date; status: string; actorId: string | null }[]): { doneAt: Date; doneById: string | null } | null {
  if (!isFinished(t.status)) return null;
  const doneAt = finishedAtFrom(history, t.closedAt ?? t.updatedAt)!;
  const by = history.find((h) => isFinished(h.status) && h.at.getTime() === doneAt.getTime())?.actorId;
  return { doneAt, doneById: by ?? t.closedById ?? t.assigneeId };
}
