import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { REASSIGN_APPROVERS } from '@/lib/taskReassign';

type Params = { params: Promise<{ id: string }> };
const Body = z.object({ reason: z.string().trim().min(5, 'Say in a few words why this task is not yours.').max(500), suggestedId: z.string().min(1).nullable().optional() });

/** GET: the open request on this task, if any. */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const req = await prisma.taskReassignRequest.findFirst({ where: { taskId: id, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
  if (!req) return NextResponse.json({ data: null });
  return NextResponse.json({ data: { id: req.id, mine: req.fromId === user.id, createdAt: req.createdAt, reason: req.reason } });
}

/** POST: the person the task is assigned to asks for it to go to someone else. Arun decides. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the request.' }, { status: 400 });

  const task = await prisma.task.findUnique({ where: { id }, select: { id: true, title: true, humanId: true, assigneeId: true, deletedAt: true, client: { select: { name: true } } } });
  if (!task || task.deletedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (task.assigneeId !== user.id) return NextResponse.json({ error: 'Only the person this task is assigned to can ask for it to be reassigned.' }, { status: 403 });
  if (await prisma.taskReassignRequest.count({ where: { taskId: id, status: 'PENDING' } })) return NextResponse.json({ error: 'A request to reassign this task is already waiting for Arun.' }, { status: 409 });
  const { reason, suggestedId } = parsed.data;
  if (suggestedId && !(await prisma.user.count({ where: { id: suggestedId, isActive: true } }))) return NextResponse.json({ error: 'That person is not an active employee.' }, { status: 400 });

  const created = await prisma.taskReassignRequest.create({ data: { taskId: id, fromId: user.id, suggestedId: suggestedId ?? null, reason } });
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
  await Promise.all(REASSIGN_APPROVERS.map((a) => createNotification(a, 'TASK_REASSIGN_REQUEST', `${me?.name ?? 'Someone'} asks to reassign a task`, `${task.humanId} ${task.title}${task.client?.name ? ` (${task.client.name})` : ''}: ${reason}`, '/tasks/reassign')));
  return NextResponse.json({ data: { id: created.id } }, { status: 201 });
}
