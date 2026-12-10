import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';
import { taskVisibilityFilter } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { countsFor, deliverableSchema, isMonth, monthRange, progressFor } from '@/lib/clientRules';

/**
 * GET ?month=yyyy-MM - what we promised each month against what was finished. A task counts when it moved to Done
 * or Closed during the month and its title has one of the line's words (no words = every finished task counts).
 * `matches` lists the counted tasks so the number can always be checked.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await loadClient(id);
  if (error) return error;
  const m = req.nextUrl.searchParams.get('month');
  const month = isMonth(m) ? m : new Date().toISOString().slice(0, 7);
  const { from, to } = monthRange(month);

  const lines = await prisma.clientDeliverable.findMany({ where: { clientId: id }, orderBy: { createdAt: 'asc' } });
  if (lines.length === 0) return NextResponse.json({ data: { month, lines: [] } });

  const tasks = await prisma.task.findMany({
    where: { clientId: id, itemType: 'TASK', deletedAt: { isSet: false }, ...taskVisibilityFilter(await taskViewer(user)) },
    select: { id: true, humanId: true, title: true }, take: 4000,
  });
  const finished = tasks.length ? await prisma.taskHistory.findMany({
    where: { taskId: { in: tasks.map((t) => t.id) }, createdAt: { gte: from, lt: to }, OR: [{ action: 'TASK_CLOSED' }, { action: 'STATUS_CHANGED', newRawValue: { in: ['DONE', 'CLOSED'] } }] },
    select: { taskId: true },
  }) : [];
  const doneIds = new Set(finished.map((f) => f.taskId)); // a task finished twice still counts once
  const done = tasks.filter((t) => doneIds.has(t.id));

  const out = lines.map((l) => {
    const matches = done.filter((t) => countsFor(t.title, l.keywords));
    return { ...progressFor({ id: l.id, label: l.label, perMonth: l.perMonth, keywords: l.keywords }, matches.length, month), matches: matches.slice(0, 25).map((t) => ({ id: t.id, humanId: t.humanId, title: t.title })) };
  });
  return NextResponse.json({ data: { month, lines: out } });
}

/** POST - add something promised each month (admin or the account lead). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = deliverableSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  if ((await prisma.clientDeliverable.count({ where: { clientId: id } })) >= 20) return NextResponse.json({ error: 'That is plenty of lines for one client.' }, { status: 400 });
  return NextResponse.json({ data: await prisma.clientDeliverable.create({ data: { clientId: id, ...parsed.data } }) }, { status: 201 });
}
