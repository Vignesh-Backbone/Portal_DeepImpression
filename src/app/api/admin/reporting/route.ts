import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';

export const maxDuration = 60;

const Body = z.object({
  lines: z.array(z.object({ userId: z.string().min(1), managerId: z.string().min(1).nullable(), also: z.array(z.string().min(1)).max(4).default([]) })).max(100),
  /** Tasks whose reporter is this person move to the assignee's (new) manager. */
  repointFrom: z.string().min(1).optional(),
  apply: z.boolean().default(false),
});

/**
 * POST: set who reports to whom (a manager, plus second managers for dual reporting), and move tasks reported by one
 * person (the CEO) to each assignee's own manager. Without `apply` it only says what would change.
 * Admins only. Tasks whose assignee reports to that same person, or has no manager, keep their reporter.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the lines.' }, { status: 400 });
  const { lines, repointFrom, apply } = parsed.data;

  const people = await prisma.user.findMany({ select: { id: true, name: true, managerId: true, alsoReportsToIds: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  const bad = lines.flatMap((l) => [l.userId, ...(l.managerId ? [l.managerId] : []), ...l.also]).filter((id) => !byId.has(id));
  if (bad.length) return NextResponse.json({ error: `Unknown people: ${[...new Set(bad)].join(', ')}` }, { status: 400 });
  if (lines.some((l) => l.managerId === l.userId || l.also.includes(l.userId))) return NextResponse.json({ error: 'Nobody can report to themselves.' }, { status: 400 });

  const managerAfter = new Map(people.map((p) => [p.id, p.managerId]));
  for (const l of lines) managerAfter.set(l.userId, l.managerId);
  const name = (id: string | null | undefined) => (id ? byId.get(id)?.name ?? id : 'nobody');
  const changes = lines.map((l) => {
    const p = byId.get(l.userId)!;
    return { person: p.name, manager: `${name(p.managerId)} → ${name(l.managerId)}`, also: `${p.alsoReportsToIds.map(name).join(', ') || '—'} → ${l.also.map(name).join(', ') || '—'}` };
  });

  let tasks: { id: string; assigneeId: string | null }[] = [];
  const moves = new Map<string, number>();
  if (repointFrom) {
    tasks = await prisma.task.findMany({ where: { reporterId: repointFrom, deletedAt: { isSet: false }, assigneeId: { not: null } }, select: { id: true, assigneeId: true } });
    tasks = tasks.filter((t) => { const m = managerAfter.get(t.assigneeId!); return !!m && m !== repointFrom && m !== t.assigneeId; });
    for (const t of tasks) { const m = managerAfter.get(t.assigneeId!)!; moves.set(m, (moves.get(m) ?? 0) + 1); }
  }
  const summary = { changes, tasksToMove: tasks.length, newReporters: [...moves].map(([id, n]) => ({ reporter: name(id), tasks: n })) };
  if (!apply) return NextResponse.json({ data: { preview: true, ...summary } });

  for (const l of lines) {
    await prisma.user.update({ where: { id: l.userId }, data: { managerId: l.managerId, alsoReportsToIds: l.also } });
  }
  const from = name(repointFrom);
  for (const t of tasks) {
    const to = managerAfter.get(t.assigneeId!)!;
    await prisma.task.update({ where: { id: t.id }, data: { reporterId: to } });
    await prisma.taskHistory.create({ data: { taskId: t.id, actorId: user.id, action: 'REPORTER_CHANGED', fieldName: 'reporter', oldValue: from, newValue: name(to) } });
  }
  await createAuditLog(user.id, 'REPORTING_LINES_SET', user.id, 'User', { lines: { before: null, after: changes.map((c) => `${c.person}: ${c.manager}${c.also !== '— → —' ? ` (also ${c.also})` : ''}`).join('; ') }, tasks: { before: null, after: `${tasks.length} moved from ${from}` } });
  return NextResponse.json({ data: { preview: false, ...summary } });
}
