/** Server side of team chat: who may see a room, unread counts, and the room list for one person. */
import { prisma } from '@/lib/prisma';
import { BRAND_TEAM_DAYS, preview, roomTitle, type ChatAlert } from '@/lib/chat';
import { chatChoices } from '@/lib/notifyPrefs';
import { pushToUser } from '@/lib/push';

/** Not deleted: some records store deletedAt as null, others leave it out. */
const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };

/** The room, only if this person is in it. */
export async function roomFor(roomId: string, userId: string) {
  const room = await prisma.chatRoom.findUnique({ where: { id: roomId } });
  return room && room.memberIds.includes(userId) ? room : null;
}

/** Unread messages per room for one person: messages by others after they last read it. */
export async function unreadByRoom(userId: string, rooms: { id: string; lastMessageAt: Date | null; lastAuthorId: string | null }[]) {
  const reads = await prisma.chatRead.findMany({ where: { userId, roomId: { in: rooms.map((r) => r.id) } } });
  const lastRead = new Map(reads.map((r) => [r.roomId, r.lastReadAt]));
  const out = new Map<string, number>();
  await Promise.all(rooms.map(async (r) => {
    if (!r.lastMessageAt) return out.set(r.id, 0);
    const since = lastRead.get(r.id);
    if (since && since >= r.lastMessageAt) return out.set(r.id, 0);
    out.set(r.id, await prisma.chatMessage.count({ where: { roomId: r.id, ...LIVE, authorId: { not: userId }, ...(since ? { createdAt: { gt: since } } : {}) } }));
  }));
  return out;
}

export async function markRead(roomId: string, userId: string) {
  const now = new Date();
  const r = await prisma.chatRead.findFirst({ where: { roomId, userId } });
  if (r) await prisma.chatRead.update({ where: { id: r.id }, data: { lastReadAt: now } });
  else await prisma.chatRead.create({ data: { roomId, userId, lastReadAt: now } });
}

export async function peopleNames(ids: string[]) {
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, avatarUrl: true, isActive: true } });
  return new Map(people.map((p) => [p.id, p]));
}

export async function roomsFor(userId: string) {
  const rooms = await prisma.chatRoom.findMany({ where: { memberIds: { has: userId } }, orderBy: { updatedAt: 'desc' }, take: 200 });
  const clientIds = [...new Set(rooms.map((r) => r.clientId).filter((x): x is string => !!x))];
  const [unread, people, logos] = await Promise.all([
    unreadByRoom(userId, rooms), peopleNames(rooms.flatMap((r) => r.memberIds)),
    clientIds.length ? prisma.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, logoUrl: true } }) : [],
  ]);
  const logoOf = new Map(logos.map((c) => [c.id, c.logoUrl]));
  const names = new Map([...people].map(([id, p]) => [id, p.name]));
  return rooms
    .map((r) => {
      const other = r.kind === 'DIRECT' ? people.get(r.memberIds.find((id) => id !== userId) ?? '') : undefined;
      return {
        id: r.id, kind: r.kind, name: r.name, title: roomTitle(r, userId, names), clientId: r.clientId, muted: (r.mutedBy ?? []).includes(userId),
        avatarUrl: r.kind === 'GROUP' ? groupPhoto(r, logoOf) : other?.avatarUrl ?? null,
        members: r.memberIds.map((id) => ({ id, name: people.get(id)?.name ?? 'Someone', avatarUrl: people.get(id)?.avatarUrl ?? null })),
        lastMessageAt: r.lastMessageAt, lastMessageText: r.lastMessageText,
        lastAuthorName: r.lastAuthorId ? (r.lastAuthorId === userId ? 'You' : people.get(r.lastAuthorId)?.name?.split(' ')[0] ?? null) : null,
        unread: unread.get(r.id) ?? 0,
      };
    })
    .sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0));
}

/** A brand's team: its account lead and the active people with a task on it (own or shared) in the last few months. */
export async function brandTeam(clientId: string): Promise<string[]> {
  const since = new Date(Date.now() - BRAND_TEAM_DAYS * 86_400_000);
  const [client, tasks] = await Promise.all([
    prisma.client.findUnique({ where: { id: clientId }, select: { accountLeadId: true } }),
    prisma.task.findMany({ where: { clientId, ...LIVE, updatedAt: { gte: since } }, select: { id: true, assigneeId: true }, take: 2000 }),
  ]);
  const parts = tasks.length ? await prisma.taskParticipant.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { userId: true } }) : [];
  const ids = [client?.accountLeadId, ...tasks.map((t) => t.assigneeId), ...parts.map((p) => p.userId)].filter((x): x is string => !!x);
  const active = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] }, isActive: true }, select: { id: true } });
  return active.map((u) => u.id);
}

/** The newest unread message of each chat with unread messages, for the pop-up alerts (muted chats left out). */
export async function chatAlerts(userId: string, rooms: { id: string; kind: string; name: string | null; memberIds: string[]; lastMessageAt: Date | null; lastMessageText: string | null; lastAuthorId: string | null; mutedBy: string[] }[], unread: Map<string, number>): Promise<ChatAlert[]> {
  const hot = rooms.filter((r) => (unread.get(r.id) ?? 0) > 0 && !(r.mutedBy ?? []).includes(userId) && r.lastMessageAt).slice(0, 10);
  if (!hot.length) return [];
  const people = await peopleNames(hot.flatMap((r) => [...r.memberIds, r.lastAuthorId ?? '']));
  const names = new Map([...people].map(([id, p]) => [id, p.name]));
  return hot.map((r) => ({
    roomId: r.id, kind: r.kind as 'DIRECT' | 'GROUP', title: roomTitle(r, userId, names),
    author: names.get(r.lastAuthorId ?? '') ?? 'Someone', text: r.lastMessageText ?? '', at: r.lastMessageAt!.toISOString(), unread: unread.get(r.id) ?? 0,
  }));
}

/** Phone and desktop alert for a new message, to everyone else in the chat who has not muted it or turned these off. */
export async function alertMembers(room: { id: string; kind: string; name: string | null; memberIds: string[]; mutedBy: string[] }, authorId: string, text: string) {
  try {
    const people = await prisma.user.findMany({ where: { id: { in: room.memberIds } }, select: { id: true, name: true, isActive: true, notifyPrefs: true } });
    const names = new Map(people.map((p) => [p.id, p.name]));
    const author = names.get(authorId) ?? 'Someone';
    await Promise.all(people
      .filter((p) => p.id !== authorId && p.isActive && !(room.mutedBy ?? []).includes(p.id) && chatChoices(p.notifyPrefs).device)
      .map((p) => pushToUser(p.id, {
        title: roomTitle(room, p.id, names), body: room.kind === 'GROUP' ? `${author.split(' ')[0]}: ${preview(text)}` : preview(text),
        url: `/chat?room=${room.id}`, tag: `chat-${room.id}`,
      })));
  } catch (e) { console.error('[chat] alert failed', (e as Error).message); }
}

/** A group's picture: its own photo, else (brand group) the brand's logo, else none. */
export function groupPhoto(r: { photoUrl?: string | null; clientId?: string | null }, logoOf: Map<string, string | null>): string | null {
  return r.photoUrl || (r.clientId ? logoOf.get(r.clientId) ?? null : null);
}
