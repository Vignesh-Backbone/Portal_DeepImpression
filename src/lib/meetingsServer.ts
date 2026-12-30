// Reading meetings for staff and for clients: who may see which, and each action point with its task's live status.
import { prisma } from '@/lib/prisma';
import type { AuthenticatedUser } from '@/lib/requireAuth';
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

/** Every meeting: Vineeth and Anju only (Vineeth, 12 Dec 2026); Prejith too from 30 Dec 2026. */
export const ALL_MEETINGS = new Set(['cmx9vaffz0000qt851pq2qa1v', 'c493nlazeaubf233ra73l5a5o', 'cmxfm3hf80001iz2wm4l2cweo']);
/** Every brand's meetings, but not internal or prospect ones: Arun. */
export const ALL_BRAND_MEETINGS = new Set(['cbsdang7pee2e9bgyb6iohs97']);

export interface MeetingAccess { me: string; all: boolean; allBrands: boolean; myClients: Set<string>; myPoints: Set<string> }

/**
 * Which meetings a staff member may see. Vineeth and Anju: all of them. Arun: every brand meeting.
 * A KAM: the meetings of the brands they lead. Everyone: a meeting they recorded, or one whose action point is their task.
 */
export async function meetingAccess(user: AuthenticatedUser): Promise<MeetingAccess> {
  if (ALL_MEETINGS.has(user.id)) return { me: user.id, all: true, allBrands: true, myClients: new Set(), myPoints: new Set() };
  const [led, mine] = await Promise.all([
    prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } }),
    prisma.task.findMany({ where: { assigneeId: user.id, momId: { not: null } }, select: { momId: true }, take: 3000 }),
  ]);
  return { me: user.id, all: false, allBrands: ALL_BRAND_MEETINGS.has(user.id), myClients: new Set(led.map((c) => c.id)), myPoints: new Set(mine.map((t) => t.momId as string)) };
}

export function canSeeMeeting(a: MeetingAccess, m: { kind: string; clientId: string | null; recordedById?: string | null; items: unknown }): boolean {
  if (a.all || m.recordedById === a.me) return true;
  if (m.kind === 'CLIENT' && (a.allBrands || (!!m.clientId && a.myClients.has(m.clientId)))) return true;
  return (Array.isArray(m.items) ? (m.items as MeetingItem[]) : []).some((i) => !!i.momId && a.myPoints.has(i.momId));
}

/** May change a meeting's client or visibility: Vineeth and Anju; Arun and the KAM for a brand meeting. */
export const canEditMeeting = (a: MeetingAccess, clientIds: (string | null)[]) =>
  a.all || clientIds.some((id) => !!id && (a.allBrands || a.myClients.has(id)));
