import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { recurringShape, scheduleProblem } from '@/lib/recurringSchema';
import { runRecurringTasks } from '@/lib/recurring';
import { istDayKey, scheduleText } from '@/lib/recurringSchedule';

const NOT_OPEN = ['DONE', 'CLOSED', 'VERIFIED'];

/** All recurring tasks, with who/what/when, the open task right now and the last few days. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const templates = await prisma.recurringTask.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] });
  if (!templates.length) return NextResponse.json({ data: [] });

  const ids = templates.map((t) => t.id);
  const userIds = [...new Set(templates.flatMap((t) => [t.assigneeId, t.createdById]).filter(Boolean) as string[])];
  const [clients, projects, people, runs, open] = await Promise.all([
    prisma.client.findMany({ where: { id: { in: [...new Set(templates.map((t) => t.clientId))] } }, select: { id: true, name: true } }),
    prisma.project.findMany({ where: { id: { in: templates.map((t) => t.projectId).filter(Boolean) as string[] } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, avatarUrl: true } }),
    prisma.recurringRun.findMany({ where: { recurringId: { in: ids } }, orderBy: { day: 'desc' }, take: 400, select: { recurringId: true, day: true, taskId: true, skipped: true } }),
    prisma.task.findMany({
      where: { recurringId: { in: ids }, deletedAt: { isSet: false }, status: { notIn: NOT_OPEN as never } },
      select: { id: true, humanId: true, title: true, status: true, recurringId: true, recurringDay: true },
    }),
  ]);
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const c = byId(clients), p = byId(projects), u = byId(people);
  const today = istDayKey();

  return NextResponse.json({
    data: templates.map((t) => {
      const mine = runs.filter((r) => r.recurringId === t.id);
      const openTask = open.filter((o) => o.recurringId === t.id).sort((a, b) => (a.recurringDay ?? '').localeCompare(b.recurringDay ?? ''))[0] ?? null;
      const skippedSince = openTask ? mine.filter((r) => r.day > (openTask.recurringDay ?? '') && r.skipped?.includes('is still open')).length : 0;
      return {
        ...t,
        schedule: scheduleText(t),
        client: c.get(t.clientId) ?? null,
        project: t.projectId ? p.get(t.projectId) ?? null : null,
        assignee: t.assigneeId ? u.get(t.assigneeId) ?? null : null,
        createdBy: u.get(t.createdById) ?? null,
        canEdit: t.createdById === user.id || user.role === 'ADMIN',
        openTask: openTask ? { ...openTask, skippedDays: skippedSince } : null,
        madeToday: mine.some((r) => r.day === today && r.taskId),
        recent: mine.slice(0, 7).map((r) => ({ day: r.day, taskId: r.taskId, skipped: r.skipped })),
      };
    }),
  });
}

/** Create a recurring task. If today is one of its days, today's task is made straight away. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = recurringShape.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form' }, { status: 400 });
  const d = parsed.data;
  const problem = scheduleProblem({ ...d, endDate: d.endDate ?? null, dayOfMonth: d.dayOfMonth ?? null });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const client = await prisma.client.findUnique({ where: { id: d.clientId }, select: { id: true } });
  if (!client) return NextResponse.json({ error: 'That client no longer exists.' }, { status: 400 });

  const created = await prisma.recurringTask.create({
    data: {
      title: d.title, description: d.description ?? null, clientId: d.clientId, projectId: d.projectId ?? null,
      assigneeId: d.assigneeId ?? null, priority: d.priority, team: d.team ?? null, estimatedMinutes: d.estimatedMinutes,
      frequency: d.frequency, weekdays: d.frequency === 'WEEKLY' ? d.weekdays : [], dayOfMonth: d.frequency === 'MONTHLY' ? d.dayOfMonth ?? null : null,
      startDate: d.startDate, endDate: d.endDate ?? null, skipIfOpen: d.skipIfOpen, active: d.active, createdById: user.id,
    },
  });
  const outcome = created.active ? await runRecurringTasks(new Date(), created.id).catch(() => []) : [];
  return NextResponse.json({ data: { id: created.id, madeToday: outcome.some((o) => o.result === 'created') } }, { status: 201 });
}
