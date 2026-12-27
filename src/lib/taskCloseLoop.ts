// What Desk should do to a task when the work for it was finished through Claude.
// Pure, so the rule is tested without the API: an admin's work lands in Done, everyone else's
// goes to Internal Review so a person still checks it, and shared work ticks only the caller's part.

export const FINISH_ORDER = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW', 'DONE', 'CLOSED'] as const;
export type FinishStatus = (typeof FINISH_ORDER)[number];
export type FinishTarget = 'INTERNAL_REVIEW' | 'CLIENT_REVIEW' | 'DONE';

export interface FinishTask {
  status:        string;
  assignMode?:   string | null;
  assigneeId?:   string | null;
  participants?: { userId: string; kind: string; partDone: boolean }[];
}

export type FinishPlan =
  | { kind: 'status'; to: FinishTarget }
  | { kind: 'part' }
  | { kind: 'none'; reason: string }
  | { kind: 'stop'; reason: string };

const LABEL: Record<string, string> = {
  TO_DO: 'To Do', IN_PROGRESS: 'In Progress', INTERNAL_REVIEW: 'Internal Review',
  CLIENT_REVIEW: 'Client Review', DONE: 'Done', CLOSED: 'Closed',
};
export const finishLabel = (s: string) => LABEL[s] ?? s;

export function planTaskFinish(task: FinishTask, viewer: { id?: string; role?: string }, moveTo?: FinishTarget): FinishPlan {
  if (task.status === 'CLOSED') return { kind: 'stop', reason: 'This task is already closed.' };

  const mode = task.assignMode ?? 'SINGLE';
  if (mode === 'OFFER' && !task.assigneeId) {
    return { kind: 'stop', reason: 'This task is still on offer to a group. Accept it first (accept_task), then finish it.' };
  }
  if (mode === 'TOGETHER') {
    const mine = viewer.id ? task.participants?.find((p) => p.userId === viewer.id && p.kind === 'COLLABORATOR') : undefined;
    if (mine?.partDone) return { kind: 'none', reason: 'Your part of this shared task is already marked done.' };
    return { kind: 'part' };
  }

  const to: FinishTarget = moveTo ?? (viewer.role === 'ADMIN' ? 'DONE' : 'INTERNAL_REVIEW');
  const at = FINISH_ORDER.indexOf(task.status as FinishStatus);
  if (at >= FINISH_ORDER.indexOf(to)) return { kind: 'none', reason: `The task is already in ${finishLabel(task.status)}.` };
  return { kind: 'status', to };
}

export function finishComment(summary: string, link?: string): string {
  const s = summary.trim();
  return `Done through Claude: ${s}${link?.trim() ? `\nOutput: ${link.trim()}` : ''}`;
}

// The stages to pass through, in order. Admins may jump; everyone else moves one step at a time (the API refuses a skip).
export function finishSteps(from: string, to: FinishTarget, isAdmin: boolean): FinishStatus[] {
  const a = FINISH_ORDER.indexOf(from as FinishStatus);
  const b = FINISH_ORDER.indexOf(to);
  if (isAdmin || a < 0) return [to];
  return FINISH_ORDER.slice(a + 1, b + 1) as FinishStatus[];
}
