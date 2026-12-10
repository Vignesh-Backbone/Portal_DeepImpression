/**
 * Overdue escalation (asked for by Vineeth, 10 Dec 2026): an overdue task goes to Arun; if Arun has not responded
 * within 12 hours it goes to Vineeth. "Responded" = Arun pressed "I'm on it", commented on the task, or changed it.
 * The job runs at 10:00 and 22:00 India time, so 12 hours = the next run. Pure rules here, no database.
 */
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';

export const ESCALATION_LEAD_ID = [...SEES_ALL_PEOPLE][0]; // Arun Das
export const ESCALATION_CEO_ID = 'cmx9vaffz0000qt851pq2qa1v'; // Vineeth T A
export const RESPONSE_WINDOW_MS = 12 * 3600e3;
/** The runs are 12 hours apart; allow for a cron that starts a little early. */
const SLACK_MS = 30 * 60e3;

const CLOSED = new Set(['DONE', 'CLOSED']);
const dayKey = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

export interface EscalationTask {
  status: string; dueDate: Date | null; assigneeId: string | null;
  escalatedToLeadAt: Date | null; escalatedToCeoAt: Date | null; escalationAckAt: Date | null;
}
export type EscalationStep = 'lead' | 'ceo' | 'clear' | null;

export function isOverdueAt(t: Pick<EscalationTask, 'status' | 'dueDate'>, now: Date): boolean {
  return !!t.dueDate && !CLOSED.has(t.status) && dayKey(t.dueDate) < dayKey(now);
}

/** What to do with one task now. `leadActedSince` = Arun commented on or changed the task after it was escalated to him. */
export function escalationStep(t: EscalationTask, now: Date, leadActedSince: boolean): EscalationStep {
  const escalated = !!(t.escalatedToLeadAt || t.escalatedToCeoAt);
  if (!isOverdueAt(t, now)) return escalated ? 'clear' : null;
  if (!t.assigneeId || t.assigneeId === ESCALATION_CEO_ID) return null;
  if (t.escalatedToCeoAt) return null;
  // Arun's own overdue task goes straight to Vineeth.
  if (t.assigneeId === ESCALATION_LEAD_ID) return 'ceo';
  if (!t.escalatedToLeadAt) return 'lead';
  const responded = !!t.escalationAckAt || leadActedSince;
  if (!responded && now.getTime() - t.escalatedToLeadAt.getTime() >= RESPONSE_WINDOW_MS - SLACK_MS) return 'ceo';
  return null;
}
