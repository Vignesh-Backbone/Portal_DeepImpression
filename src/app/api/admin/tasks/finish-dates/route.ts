import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { FINISHED } from '@/lib/taskScore';
import { finishFromHistory } from '@/lib/taskFinish';

/**
 * Fills the finish date and person on tasks finished before Desk recorded them (16 Dec 2026), from each task's history.
 * GET shows what would be filled; POST fills it. Only empty dates are touched, so running it again changes nothing.
 */
async function missing() {
  const tasks = await prisma.task.findMany({
    where: { deletedAt: { isSet: false }, status: { in: [...FINISHED] }, OR: [{ doneAt: null }, { doneAt: { isSet: false } }] },
    select: { id: true, humanId: true, status: true, assigneeId: true, closedAt: true, closedById: true, updatedAt: true },
  });
  const history = await prisma.taskHistory.findMany({
    where: { taskId: { in: tasks.map((t) => t.id) }, action: 'STATUS_CHANGED' },
    select: { taskId: true, actorId: true, newRawValue: true, createdAt: true },
  });
  return tasks.flatMap((t) => {
    const f = finishFromHistory(t, history.filter((h) => h.taskId === t.id && h.newRawValue).map((h) => ({ at: h.createdAt, status: h.newRawValue!, actorId: h.actorId })));
    return f ? [{ id: t.id, humanId: t.humanId, ...f }] : [];
  });
}

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  const rows = await missing();
  return NextResponse.json({ data: { count: rows.length, rows } });
}

export async function POST(_req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  const rows = await missing();
  for (const r of rows) await prisma.task.update({ where: { id: r.id }, data: { doneAt: r.doneAt, doneById: r.doneById } });
  return NextResponse.json({ data: { filled: rows.length } });
}
