import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { CHAT_MAX_TEXT, preview, taskIdsIn } from '@/lib/chat';
import { alertMembers, markRead, roomFor } from '@/lib/chatServer';

/** Not deleted: some records store deletedAt as null, others leave it out. */
const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };

const schema = z.object({ text: z.string().trim().min(1).max(CHAT_MAX_TEXT) });

/** POST /api/chat/rooms/:id/messages: send a message. Task IDs in it (TASK-095) are kept so they show as links. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const room = await roomFor(id, user.id);
  if (!room) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Write a message first.' }, { status: 400 });
  const ids = taskIdsIn(p.data.text);
  const refs = ids.length
    ? (await prisma.task.findMany({ where: { humanId: { in: ids }, ...LIVE }, select: { id: true, humanId: true } }))
    : [];
  const now = new Date();
  const msg = await prisma.chatMessage.create({ data: { roomId: id, authorId: user.id, text: p.data.text, taskRefs: refs.length ? refs : undefined, createdAt: now } });
  await prisma.chatRoom.update({ where: { id }, data: { lastMessageAt: now, lastMessageText: preview(p.data.text), lastAuthorId: user.id } });
  await markRead(id, user.id);
  after(() => alertMembers(room, user.id, p.data.text));
  return NextResponse.json({ data: { id: msg.id, createdAt: msg.createdAt } }, { status: 201 });
}
