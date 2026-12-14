import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { unreadByRoom } from '@/lib/chatServer';

/** GET /api/chat/unread: how many unread messages I have across all chats (the header badge). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const rooms = await prisma.chatRoom.findMany({ where: { memberIds: { has: user.id }, lastMessageAt: { not: null } }, select: { id: true, lastMessageAt: true, lastAuthorId: true } });
  const per = await unreadByRoom(user.id, rooms);
  let total = 0, chats = 0;
  for (const n of per.values()) { total += n; if (n) chats++; }
  return NextResponse.json({ data: { total, chats } });
}
