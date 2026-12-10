import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { mayDecideReassign } from '@/lib/taskReassign';

type Params = { params: Promise<{ id: string }> };
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), toId: z.string().min(1), note: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('reject'), note: z.string().trim().min(3, 'Say why, so the person knows what to do.').max(500) }),
]);

/** PATCH: Arun (or an admin) approves a request and picks who takes the task, or turns it down. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!mayDecideReassign(user)) return NextResponse.json({ error: 'Only Arun or an admin can decide reassignment requests.' }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the request.' }, { status: 400 });

  const r = await prisma.taskReassignRequest.findUnique({ where: { id } });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (r.status !== 'PENDING') return NextResponse.json({ error: 'This request was already decided.' }, { status: 409 });
  const task = await prisma.task.findUnique({ where: { id: r.taskId }, select: { id: true, title: true, humanId: true, assigneeId: true, deletedAt: true, assignee: { select: { name: true } } } });
  if (!task || task.deletedAt) return NextResponse.json({ error: 'The task is gone.' }, { status: 404 });
  const link = `/tasks?task=${task.id}`, me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });

  if (parsed.data.action === 'reject') {
    await prisma.taskReassignRequest.update({ where: { id }, data: { status: 'REJECTED', decidedById: user.id, decidedAt: new Date(), note: parsed.data.note } });
    await createNotification(r.fromId, 'TASK_REASSIGN_REQUEST', `Reassignment not approved: ${task.humanId}`, `${me?.name ?? 'Arun'}: ${parsed.data.note}`, link);
    return NextResponse.json({ data: { status: 'REJECTED' } });
  }

  const to = await prisma.user.findFirst({ where: { id: parsed.data.toId, isActive: true }, select: { id: true, name: true } });
  if (!to) return NextResponse.json({ error: 'Pick an active employee.' }, { status: 400 });
  if (to.id === task.assigneeId) return NextResponse.json({ error: 'The task is already assigned to that person.' }, { status: 400 });
  await prisma.task.update({ where: { id: task.id }, data: { assigneeId: to.id } });
  await prisma.taskHistory.create({ data: { taskId: task.id, actorId: user.id, action: 'ASSIGNEE_CHANGED', fieldName: 'assignee', oldValue: task.assignee?.name ?? 'Unassigned', newValue: to.name, oldRawValue: task.assigneeId ?? '', newRawValue: to.id, metadata: { reassignRequestId: id, reason: r.reason } } });
  await prisma.taskReassignRequest.update({ where: { id }, data: { status: 'APPROVED', decidedById: user.id, decidedAt: new Date(), newId: to.id, note: parsed.data.note ?? null } });
  await Promise.all([
    createNotification(to.id, 'TASK_ASSIGNED', `Task reassigned to you: ${task.humanId}`, `${task.title}. Moved by ${me?.name ?? 'Arun'}.`, link),
    createNotification(r.fromId, 'TASK_REASSIGN_REQUEST', `Reassignment approved: ${task.humanId}`, `${task.title} now sits with ${to.name}.`, link),
  ]);
  return NextResponse.json({ data: { status: 'APPROVED', to: to.name } });
}
