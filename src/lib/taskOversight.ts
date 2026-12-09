/**
 * Task leads: people an owner put on the "tasklead" list (in the user's moduleAccess) may set the priority of any
 * task they can see, even one they are not working on. Everyone can already see and comment on colleagues' tasks;
 * nothing else about a task (who has it, its client, dates, status, privacy) opens up with this.
 */
export const TASK_LEAD_MODULE = 'tasklead';

export function mayPrioritise(a: { moduleAccess: unknown; /** The fields this edit sends. */ sent: readonly string[] }): boolean {
  if (!Array.isArray(a.moduleAccess) || !a.moduleAccess.includes(TASK_LEAD_MODULE)) return false;
  return a.sent.length === 1 && a.sent[0] === 'priority';
}
