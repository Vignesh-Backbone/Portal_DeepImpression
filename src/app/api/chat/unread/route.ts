import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { chatAlerts, unreadByRoom } from '@/lib/chatServer';

/** GET /api/chat/unread: how many unread messages I have across all chats (the header badge), and the newest of each for the pop-ups. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const rooms = await prisma.chatRoom.findMany({ where: { memberIds: { has: user.id }, lastMessageAt: { not: null } }, select: { id: true, kind: true, name: true, memberIds: true, lastMessageAt: true, lastMessageText: true, lastAuthorId: true, mutedBy: true } });
  const per = await unreadByRoom(user.id, rooms);
  let total = 0, chats = 0;
  for (const n of per.values()) { total += n; if (n) chats++; }
  return NextResponse.json({ data: { total, chats, latest: await chatAlerts(user.id, rooms, per) } });
}
