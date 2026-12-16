import type { Prisma, Role } from '@prisma/client';

/**
 * Who sees which tasks (Vineeth, 10 Dec 2026: "restrict only their task visibility").
 *
 *   Admins and the people who see everyone's tasks (Arun and Waseem, see seesAll.ts): every task.
 *   Everyone else: only the tasks they are part of (assignee, reporter or sharing it), the tasks of the people who
 *   report to them, and the tasks of the clients they are the account lead of.
 *
 * A private task stays private: only its assignee, reporter, the people sharing it and Admins see it, even for a
 * manager or the client's account lead.
 */
export interface TaskViewer { id: string; role: Role; all: boolean; reports: string[]; clients: string[] }

export function taskVisibilityFilter(v: TaskViewer): Pick<Prisma.TaskWhereInput, 'OR'> | Record<string, never> {
  if (v.role === 'ADMIN') return {};
  const mine: Prisma.TaskWhereInput[] = [
    { assigneeId: v.id },
    { reporterId: v.id },
    { participants: { some: { userId: v.id } } },
  ];
  if (v.all) return { OR: [...mine, { isPrivate: { not: true } }] };
  if (v.reports.length) mine.push({ isPrivate: { not: true }, assigneeId: { in: v.reports } });
  if (v.clients.length) mine.push({ isPrivate: { not: true }, clientId: { in: v.clients } });
  return { OR: mine };
}

/** Whether the person does the task: assigned to them, shared with them or offered to them. These are on their own Task Board. */
export const isOnTask = (t: { assigneeId: string | null; participants?: { userId: string }[] }, userId: string) => t.assigneeId === userId || !!t.participants?.some((p) => p.userId === userId);

/** Whether a specific task (already fetched) may be seen by this viewer. */
export function canViewTask(
  task: { isPrivate: boolean; assigneeId: string | null; reporterId: string; participants?: { userId: string }[]; clientId?: string | null },
  v: TaskViewer,
): boolean {
  if (v.role === 'ADMIN') return true;
  if (task.assigneeId === v.id || task.reporterId === v.id || !!task.participants?.some((p) => p.userId === v.id)) return true;
  if (task.isPrivate) return false;
  if (v.all) return true;
  return (!!task.assigneeId && v.reports.includes(task.assigneeId)) || (!!task.clientId && v.clients.includes(task.clientId));
}
