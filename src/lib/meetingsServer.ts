// Reading meetings for staff and for clients: who may see which, and each action point with its task's live status.
import { prisma } from '@/lib/prisma';
import type { AuthenticatedUser } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { hasModule } from '@/lib/finance/scope';
import { itemState, type ItemState, type MeetingItem } from '@/lib/meetings';

export interface ItemView extends MeetingItem { state: ItemState; task: { id: string; humanId: string; assignee: string | null; dueDate: string | null } | null }

/** Each action point with the status of its task (the task carries the action point's momId). */
export async function withTaskStates(meetings: { items: unknown }[]): Promise<ItemView[][]> {
  const lists = meetings.map((m) => (Array.isArray(m.items) ? (m.items as MeetingItem[]) : []));
  const ids = [...new Set(lists.flat().map((i) => i.momId).filter((x): x is string => !!x))];
  const tasks = ids.length ? await prisma.task.findMany({
    where: { momId: { in: ids }, deletedAt: { isSet: false } },
    select: { id: true, humanId: true, momId: true, status: true, dueDate: true, assignee: { select: { name: true } } },
  }) : [];
  const byMom = new Map(tasks.map((t) => [t.momId as string, t]));
  return lists.map((items) => items.map((i) => {
    const t = i.momId ? byMom.get(i.momId) : undefined;
    return { ...i, state: itemState(t?.status), task: t ? { id: t.id, humanId: t.humanId, assignee: t.assignee?.name ?? null, dueDate: t.dueDate ? t.dueDate.toISOString() : null } : null };
  }));
}

export interface MeetingAccess { all: boolean; prospects: boolean; myPoints: Set<string> }

/**
 * Which meetings a staff member may see. Admins, Operations and everyone who sees every client: all of them.
 * Everyone else: every client meeting, prospect meetings when they have the Sales Funnel, and internal meetings
 * that gave them a task.
 */
export async function meetingAccess(user: AuthenticatedUser): Promise<MeetingAccess> {
  if (seesEveryClient(user)) return { all: true, prospects: true, myPoints: new Set() };
  const [me, mine] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true } }),
    prisma.task.findMany({ where: { assigneeId: user.id, momId: { not: null } }, select: { momId: true }, take: 3000 }),
  ]);
  return { all: false, prospects: hasModule({ role: user.role, moduleAccess: me?.moduleAccess ?? [] }, 'sales'), myPoints: new Set(mine.map((t) => t.momId as string)) };
}

export function canSeeMeeting(a: MeetingAccess, m: { kind: string; items: unknown }): boolean {
  if (a.all || m.kind === 'CLIENT') return true;
  if (m.kind === 'PROSPECT') return a.prospects;
  return (Array.isArray(m.items) ? (m.items as MeetingItem[]) : []).some((i) => !!i.momId && a.myPoints.has(i.momId));
}
