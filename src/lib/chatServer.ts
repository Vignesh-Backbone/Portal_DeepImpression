/** Server side of team chat: who may see a room, unread counts, and the room list for one person. */
import { prisma } from '@/lib/prisma';
import { roomTitle } from '@/lib/chat';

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
    out.set(r.id, await prisma.chatMessage.count({ where: { roomId: r.id, deletedAt: null, authorId: { not: userId }, ...(since ? { createdAt: { gt: since } } : {}) } }));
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
  const [unread, people] = await Promise.all([unreadByRoom(userId, rooms), peopleNames(rooms.flatMap((r) => r.memberIds))]);
  const names = new Map([...people].map(([id, p]) => [id, p.name]));
  return rooms
    .map((r) => {
      const other = r.kind === 'DIRECT' ? people.get(r.memberIds.find((id) => id !== userId) ?? '') : undefined;
      return {
        id: r.id, kind: r.kind, name: r.name, title: roomTitle(r, userId, names),
        avatarUrl: other?.avatarUrl ?? null,
        members: r.memberIds.map((id) => ({ id, name: people.get(id)?.name ?? 'Someone', avatarUrl: people.get(id)?.avatarUrl ?? null })),
        lastMessageAt: r.lastMessageAt, lastMessageText: r.lastMessageText,
        lastAuthorName: r.lastAuthorId ? (r.lastAuthorId === userId ? 'You' : people.get(r.lastAuthorId)?.name?.split(' ')[0] ?? null) : null,
        unread: unread.get(r.id) ?? 0,
      };
    })
    .sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0));
}
