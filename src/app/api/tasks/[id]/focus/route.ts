import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createTaskHistory } from '@/lib/taskHistory';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { formatEffort } from '@/lib/effortUtils';

const schema = z.object({ minutes: z.number().int().min(1).max(240) });

/**
 * POST — log a finished focus session as time spent on the task.
 * Adds to the task's focus time (shown in the panel, and offered as the actual effort when it is marked done)
 * and writes a line in the task's history.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'minutes (1-240) is required' }, { status: 400 });
  const { minutes } = parsed.data;

  const task = await prisma.task.findUnique({
    where:  { id },
    select: { id: true, deletedAt: true, status: true, assigneeId: true, reporterId: true, isPrivate: true, focusMinutes: true, participants: { select: { userId: true } } },
  });
  if (!task || task.deletedAt || !canViewTask(task, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (task.status === 'CLOSED') return NextResponse.json({ error: 'This task is closed.' }, { status: 400 });

  const total = (task.focusMinutes ?? 0) + minutes;
  await prisma.task.update({ where: { id }, data: { focusMinutes: total } });
  await createTaskHistory({
    taskId: id, actorId: user.id, action: 'FOCUS_LOGGED',
    fieldName: 'focus', newValue: formatEffort(minutes),
    metadata: { minutes, total },
  }, prisma);

  return NextResponse.json({ data: { focusMinutes: total } });
}
