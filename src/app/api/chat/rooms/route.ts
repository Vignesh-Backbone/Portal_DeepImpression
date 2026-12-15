import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { CHAT_MAX_GROUP, chatMembers, directKey } from '@/lib/chat';
import { roomsFor } from '@/lib/chatServer';

/** GET /api/chat/rooms: my chats, newest first, with unread counts. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  return NextResponse.json({ data: await roomsFor(user.id) });
}

const schema = z.object({ userIds: z.array(z.string().min(1)).max(CHAT_MAX_GROUP).default([]), name: z.string().trim().max(80).optional(), clientId: z.string().min(1).optional() });

/**
 * POST /api/chat/rooms: start a chat. One other person and no name = the one-to-one chat with them (the existing one
 * if there is one). Otherwise a group. With clientId: that brand's group (one per brand); if it exists already, the people
 * chosen, and the person asking, are added to it.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pick at least one person.' }, { status: 400 });
  const members = chatMembers(user.id, parsed.data.userIds);
  if (parsed.data.clientId) {
    const client = await prisma.client.findUnique({ where: { id: parsed.data.clientId }, select: { id: true, name: true } });
    if (!client) return NextResponse.json({ error: 'That brand was not found.' }, { status: 400 });
    const ok = (await prisma.user.findMany({ where: { id: { in: members }, isActive: true }, select: { id: true } })).map((u) => u.id);
    const existing = await prisma.chatRoom.findFirst({ where: { clientId: client.id, kind: 'GROUP' } });
    if (existing) {
      const all = [...new Set([...existing.memberIds, ...ok])].slice(0, CHAT_MAX_GROUP);
      await prisma.chatRoom.update({ where: { id: existing.id }, data: { memberIds: all } });
      return NextResponse.json({ data: { id: existing.id } });
    }
    const room = await prisma.chatRoom.create({ data: { kind: 'GROUP', clientId: client.id, name: parsed.data.name || client.name, memberIds: ok.slice(0, CHAT_MAX_GROUP), createdById: user.id } });
    return NextResponse.json({ data: { id: room.id } }, { status: 201 });
  }
  if (!parsed.data.userIds.length) return NextResponse.json({ error: 'Pick at least one person.' }, { status: 400 });
  const active = await prisma.user.count({ where: { id: { in: members }, isActive: true } });
  if (active !== members.length) return NextResponse.json({ error: 'Someone in that list is not on Desk.' }, { status: 400 });
  const others = members.filter((id) => id !== user.id);
  if (others.length === 1 && !parsed.data.name) {
    const key = directKey(user.id, others[0]);
    const existing = await prisma.chatRoom.findFirst({ where: { directKey: key } });
    if (existing) return NextResponse.json({ data: { id: existing.id } });
    const room = await prisma.chatRoom.create({ data: { kind: 'DIRECT', memberIds: members, directKey: key, createdById: user.id } });
    return NextResponse.json({ data: { id: room.id } }, { status: 201 });
  }
  if (others.length < 1) return NextResponse.json({ error: 'Pick at least one person.' }, { status: 400 });
  const room = await prisma.chatRoom.create({ data: { kind: 'GROUP', name: parsed.data.name || null, memberIds: members, createdById: user.id } });
  return NextResponse.json({ data: { id: room.id } }, { status: 201 });
}
