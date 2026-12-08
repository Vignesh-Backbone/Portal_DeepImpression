/**
 * Handing a task over: normally only the task's creator or an admin may change who a task is assigned to.
 * People an owner put on the "reassign" list may also pass a task that is assigned to THEM on to someone else.
 * Nothing else about the task (client, project, privacy, approvals) opens up with it.
 */
export const REASSIGN_MODULE = 'reassign';

export function mayHandOver(a: {
  moduleAccess: unknown;
  /** Who the task is assigned to right now. */
  assigneeId: string | null;
  userId: string;
  /** The owner-level fields this edit would change. */
  changed: readonly string[];
}): boolean {
  if (!Array.isArray(a.moduleAccess) || !a.moduleAccess.includes(REASSIGN_MODULE)) return false;
  if (a.assigneeId !== a.userId) return false;
  return a.changed.length === 1 && a.changed[0] === 'assigneeId';
}
