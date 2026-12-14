import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { roomFor } from '@/lib/chatServer';

async function own(id: string, userId: string) {
  const m = await prisma.chatMessage.findUnique({ where: { id } });
  if (!m || !(await roomFor(m.roomId, userId))) return null;
  return m;
}

const patch = z.object({ taskId: z.string().min(1) });

/** PATCH /api/chat/messages/:id: record the task made from this message (anyone in the chat can make one). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const m = await own(id, user.id);
  if (!m) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const p = patch.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid' }, { status: 400 });
  const task = await prisma.task.findUnique({ where: { id: p.data.taskId }, select: { id: true } });
  if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });
  await prisma.chatMessage.update({ where: { id }, data: { taskId: task.id } });
  return NextResponse.json({ ok: true });
}

/** DELETE /api/chat/messages/:id: take back your own message (it shows as "Message deleted"). */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const m = await own(id, user.id);
  if (!m) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (m.authorId !== user.id) return NextResponse.json({ error: 'You can only delete your own messages.' }, { status: 403 });
  await prisma.chatMessage.update({ where: { id }, data: { deletedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
