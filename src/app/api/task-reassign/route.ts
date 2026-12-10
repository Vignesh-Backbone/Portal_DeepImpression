import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { mayDecideReassign } from '@/lib/taskReassign';

/** GET: reassignment requests. Arun and admins see everyone's; others see their own. ?status=PENDING|ALL */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const all = req.nextUrl.searchParams.get('status') === 'ALL';
  const decider = mayDecideReassign(user);
  const rows = await prisma.taskReassignRequest.findMany({
    where: { ...(all ? {} : { status: 'PENDING' }), ...(decider ? {} : { fromId: user.id }) },
    orderBy: { createdAt: 'desc' }, take: 100,
  });
  const tasks = await prisma.task.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.taskId))] } }, select: { id: true, humanId: true, title: true, dueDate: true, status: true, client: { select: { name: true } } } });
  const ids = [...new Set(rows.flatMap((r) => [r.fromId, r.suggestedId, r.newId, r.decidedById]).filter((x): x is string => !!x))];
  const people = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const taskOf = new Map(tasks.map((t) => [t.id, t]));
  return NextResponse.json({
    data: {
      decider,
      items: rows.map((r) => ({
        id: r.id, status: r.status, reason: r.reason, note: r.note, createdAt: r.createdAt, decidedAt: r.decidedAt,
        task: taskOf.get(r.taskId) ? { id: r.taskId, humanId: taskOf.get(r.taskId)!.humanId, title: taskOf.get(r.taskId)!.title, client: taskOf.get(r.taskId)!.client?.name ?? null, dueDate: taskOf.get(r.taskId)!.dueDate, status: taskOf.get(r.taskId)!.status } : null,
        from: { id: r.fromId, name: people.get(r.fromId) ?? 'Unknown' },
        suggested: r.suggestedId ? { id: r.suggestedId, name: people.get(r.suggestedId) ?? 'Unknown' } : null,
        newPerson: r.newId ? people.get(r.newId) ?? null : null,
        decidedBy: r.decidedById ? people.get(r.decidedById) ?? null : null,
      })),
    },
  });
}
