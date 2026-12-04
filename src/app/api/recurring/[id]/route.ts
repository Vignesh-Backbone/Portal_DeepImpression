import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { recurringShape, scheduleProblem } from '@/lib/recurringSchema';
import { runRecurringTasks } from '@/lib/recurring';

async function load(id: string, userId: string, role: string) {
  const t = await prisma.recurringTask.findUnique({ where: { id } });
  if (!t) return { t: null, res: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  if (t.createdById !== userId && role !== 'ADMIN') return { t: null, res: NextResponse.json({ error: 'Only the person who set it up, or an admin, can change it.' }, { status: 403 }) };
  return { t, res: null };
}

/** Edit, pause or resume a recurring task. Tasks it already made are not touched. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const { t, res } = await load(id, user.id, user.role);
  if (!t) return res!;

  const parsed = recurringShape.partial().safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form' }, { status: 400 });
  const d = parsed.data;
  const merged = {
    frequency: d.frequency ?? t.frequency,
    weekdays: d.weekdays ?? t.weekdays,
    dayOfMonth: d.dayOfMonth !== undefined ? d.dayOfMonth ?? null : t.dayOfMonth,
    startDate: d.startDate ?? t.startDate,
    endDate: d.endDate !== undefined ? d.endDate ?? null : t.endDate,
  };
  const problem = scheduleProblem(merged);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (d.clientId && !(await prisma.client.findUnique({ where: { id: d.clientId }, select: { id: true } }))) {
    return NextResponse.json({ error: 'That client no longer exists.' }, { status: 400 });
  }

  const updated = await prisma.recurringTask.update({
    where: { id },
    data: {
      ...(d.title !== undefined && { title: d.title }),
      ...(d.description !== undefined && { description: d.description ?? null }),
      ...(d.clientId !== undefined && { clientId: d.clientId }),
      ...(d.projectId !== undefined && { projectId: d.projectId ?? null }),
      ...(d.assigneeId !== undefined && { assigneeId: d.assigneeId ?? null }),
      ...(d.priority !== undefined && { priority: d.priority }),
      ...(d.team !== undefined && { team: d.team ?? null }),
      ...(d.estimatedMinutes !== undefined && { estimatedMinutes: d.estimatedMinutes }),
      ...(d.skipIfOpen !== undefined && { skipIfOpen: d.skipIfOpen }),
      ...(d.active !== undefined && { active: d.active }),
      frequency: merged.frequency,
      weekdays: merged.frequency === 'WEEKLY' ? merged.weekdays : [],
      dayOfMonth: merged.frequency === 'MONTHLY' ? merged.dayOfMonth : null,
      startDate: merged.startDate,
      endDate: merged.endDate,
    },
  });
  // Resuming (or editing) on one of its days: make today's task if it hasn't been made yet
  if (updated.active) await runRecurringTasks(new Date(), id).catch(() => []);
  return NextResponse.json({ data: { id } });
}

/** Stop and remove a recurring task. The tasks it already made stay on the board. */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const { t, res } = await load(id, user.id, user.role);
  if (!t) return res!;
  await prisma.recurringTask.delete({ where: { id } }); // its day records go with it (cascade); tasks keep their mark
  return NextResponse.json({ data: { deleted: true } });
}
