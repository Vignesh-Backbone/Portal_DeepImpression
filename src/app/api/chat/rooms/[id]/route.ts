import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { CHAT_MAX_GROUP } from '@/lib/chat';
import { groupPhoto, markRead, peopleNames, roomFor } from '@/lib/chatServer';

/**
 * GET /api/chat/rooms/:id?after=<iso>: the room's messages, oldest first (the last 100, or only those after `after`
 * while the chat is open). Reading marks the room read, unless an admin is only previewing as someone.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const room = await roomFor(id, user.id);
  if (!room) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const after = req.nextUrl.searchParams.get('after');
  const since = after && !Number.isNaN(Date.parse(after)) ? new Date(after) : null;
  const rows = await prisma.chatMessage.findMany({
    where: { roomId: id, ...(since ? { createdAt: { gt: since } } : {}) },
    orderBy: { createdAt: 'desc' }, take: 100,
  });
  rows.reverse();
  const people = await peopleNames([...rows.map((m) => m.authorId), ...room.memberIds]);
  if (!user.viewingAs) await markRead(id, user.id);
  const logo = room.clientId ? (await prisma.client.findUnique({ where: { id: room.clientId }, select: { logoUrl: true } }))?.logoUrl ?? null : null;
  const photoUrl = room.kind === 'GROUP' ? groupPhoto(room, new Map(room.clientId ? [[room.clientId, logo]] : [])) : null;
  return NextResponse.json({
    data: rows.map((m) => ({
      id: m.id, authorId: m.authorId, authorName: people.get(m.authorId)?.name ?? 'Someone', authorAvatar: people.get(m.authorId)?.avatarUrl ?? null,
      text: m.deletedAt ? '' : m.text, deleted: !!m.deletedAt, taskRefs: m.deletedAt ? [] : (m.taskRefs ?? []), taskId: m.taskId, createdAt: m.createdAt, editedAt: m.editedAt,
    })),
    room: { id: room.id, kind: room.kind, name: room.name, clientId: room.clientId, photoUrl, hasOwnPhoto: !!room.photoUrl, muted: (room.mutedBy ?? []).includes(user.id), members: room.memberIds.map((mid) => ({ id: mid, name: people.get(mid)?.name ?? 'Someone', avatarUrl: people.get(mid)?.avatarUrl ?? null })) },
  });
}

const patch = z.object({ name: z.string().trim().max(80).optional(), addIds: z.array(z.string().min(1)).max(CHAT_MAX_GROUP).optional(), leave: z.boolean().optional(), mute: z.boolean().optional() });

/** PATCH /api/chat/rooms/:id: mute or unmute a chat's pop-up alerts (any chat), or rename a group, add people to it, or leave it. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const room = await roomFor(id, user.id);
  if (!room) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const p = patch.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid' }, { status: 400 });
  if (p.data.mute !== undefined) {
    const mutedBy = p.data.mute ? [...new Set([...(room.mutedBy ?? []), user.id])] : (room.mutedBy ?? []).filter((m) => m !== user.id);
    await prisma.chatRoom.update({ where: { id }, data: { mutedBy } });
    return NextResponse.json({ ok: true });
  }
  if (room.kind !== 'GROUP') return NextResponse.json({ error: 'Only group chats can be changed.' }, { status: 400 });
  let members = room.memberIds;
  if (p.data.addIds?.length) {
    const ok = await prisma.user.findMany({ where: { id: { in: p.data.addIds }, isActive: true }, select: { id: true } });
    members = [...new Set([...members, ...ok.map((u) => u.id)])].slice(0, CHAT_MAX_GROUP);
  }
  if (p.data.leave) members = members.filter((m) => m !== user.id);
  await prisma.chatRoom.update({ where: { id }, data: { memberIds: members, ...(p.data.name !== undefined ? { name: p.data.name || null } : {}) } });
  return NextResponse.json({ ok: true });
}
