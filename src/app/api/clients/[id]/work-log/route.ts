import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageClient, loadClient } from '@/lib/clientAccess';
import { taskVisibilityFilter } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { teamOf, workSchema } from '@/lib/clientWork';
import { syncTaskWork } from '@/lib/clientWorkAuto';

/**
 * GET - the record of work done for this client (everything but removed entries), newest first, plus the finished
 * tasks that have no entry yet so they can be logged in one step.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!/\binternal\b/i.test(client.name)) await syncTaskWork(id);
  const [entries, tasks] = await Promise.all([
    prisma.clientWork.findMany({ where: { clientId: id, status: { not: 'REMOVED' } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 500 }),
    prisma.task.findMany({
      where: { clientId: id, deletedAt: { isSet: false }, isPrivate: false, status: { in: ['DONE', 'VERIFIED', 'CLOSED'] }, ...taskVisibilityFilter(await taskViewer(user)) },
      select: { id: true, humanId: true, title: true, doneAt: true, closedAt: true, updatedAt: true, actualMinutes: true, assignee: { select: { id: true, name: true, department: true } } },
      orderBy: { updatedAt: 'desc' }, take: 60,
    }),
  ]);
  const logged = new Set(entries.map((e) => e.taskId).filter(Boolean));
  const unlogged = tasks.filter((t) => !logged.has(t.id)).slice(0, 20).map((t) => ({
    id: t.id, humanId: t.humanId, title: t.title, date: (t.doneAt ?? t.closedAt ?? t.updatedAt).toISOString().slice(0, 10), minutes: t.actualMinutes,
    doneById: t.assignee?.id ?? null, doneByName: t.assignee?.name ?? null, team: teamOf(t.assignee?.department),
  }));
  return NextResponse.json({ data: { entries, unlogged, canApprove: canManageClient(user, client), me: { id: user.id, team: teamOf(user.department) } } });
}

/** POST - log a piece of work. Anyone on the team may; it reaches the client once the account lead or an admin approves it. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  const parsed = workSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const v = parsed.data;
  const doer = v.doneById && v.doneById !== user.id ? await prisma.user.findFirst({ where: { id: v.doneById, isActive: true }, select: { id: true, name: true } }) : { id: user.id, name: user.name };
  if (!doer) return NextResponse.json({ error: 'Pick who did the work.' }, { status: 400 });
  if (v.taskId) {
    const task = await prisma.task.findFirst({ where: { id: v.taskId, clientId: id, deletedAt: { isSet: false }, isPrivate: false }, select: { id: true } });
    if (!task) return NextResponse.json({ error: 'That task is not one of this client\'s.' }, { status: 400 });
    if (await prisma.clientWork.count({ where: { taskId: v.taskId, status: { not: 'REMOVED' } } })) return NextResponse.json({ error: 'That task is already logged.' }, { status: 409 });
  }
  const approver = canManageClient(user, client);
  const row = await prisma.clientWork.create({ data: {
    clientId: id, taskId: v.taskId ?? null, date: v.date, title: v.title, team: v.team, job: v.job, count: v.count, minutes: v.minutes ?? null,
    kind: v.kind, amount: v.kind === 'KEPT_RUNNING' ? null : v.amount ?? null, currency: v.currency, how: v.how || null, proofUrl: v.proofUrl || null,
    doneById: doer.id, doneByName: doer.name, createdById: user.id,
    // the account lead's own entries need no second look
    ...(approver ? { status: 'APPROVED', reviewedById: user.id, reviewedByName: user.name, reviewedAt: new Date() } : {}),
  } });
  return NextResponse.json({ data: row }, { status: 201 });
}
