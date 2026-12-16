import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { REACTION_KEYS, toggleReaction } from '@/lib/fun/reactions';

const schema = z.object({ reaction: z.enum(REACTION_KEYS) });

/** React to a task comment with an emoji (tap again to take it back). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; commentId: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Unknown reaction' }, { status: 400 });

  const task = await prisma.task.findUnique({
    where: { id: params.id },
    select: { isPrivate: true, clientId: true, assigneeId: true, reporterId: true, participants: { select: { userId: true } } },
  });
  if (!task || !canViewTask(task, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const comment = await prisma.comment.findUnique({ where: { id: params.commentId }, select: { id: true, taskId: true, reactions: true, deletedAt: true } });
  if (!comment || comment.taskId !== params.id || comment.deletedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const reactions = toggleReaction(comment.reactions, parsed.data.reaction, user.id);
  await prisma.comment.update({ where: { id: comment.id }, data: { reactions } });
  return NextResponse.json({ data: { reactions } });
}
