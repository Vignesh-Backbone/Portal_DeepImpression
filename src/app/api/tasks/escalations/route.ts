import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { ESCALATION_LEAD_ID, RESPONSE_WINDOW_MS } from '@/lib/taskEscalation';
import { runTaskEscalations } from '@/lib/taskEscalationServer';

const mayView = (u: { id: string; role: string }) => u.role === 'ADMIN' || u.id === ESCALATION_LEAD_ID;

/** GET: escalated overdue tasks (Arun and admins). ?preview=1 (admins): what the next run would escalate, changing nothing. */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!mayView(user)) return NextResponse.json({ error: 'Escalations are for Arun and admins.' }, { status: 403 });
  if (req.nextUrl.searchParams.get('preview') === '1' && user.role === 'ADMIN') return NextResponse.json({ data: await runTaskEscalations(new Date(), true) });
  const rows = await prisma.task.findMany({
    where: { deletedAt: { isSet: false }, OR: [{ escalatedToLeadAt: { not: null } }, { escalatedToCeoAt: { not: null } }] },
    select: { id: true, humanId: true, title: true, status: true, dueDate: true, escalatedToLeadAt: true, escalatedToCeoAt: true, escalationAckAt: true, assignee: { select: { name: true } }, client: { select: { name: true } } },
    orderBy: { dueDate: 'asc' }, take: 500,
  });
  return NextResponse.json({
    data: {
      canAck: user.id === ESCALATION_LEAD_ID,
      items: rows.map((t) => ({
        id: t.id, humanId: t.humanId, title: t.title, status: t.status, dueDate: t.dueDate, assignee: t.assignee?.name ?? null, client: t.client?.name ?? null,
        escalatedAt: t.escalatedToLeadAt, toVineethAt: t.escalatedToCeoAt, ackAt: t.escalationAckAt,
        goesToVineethAt: !t.escalatedToCeoAt && !t.escalationAckAt && t.escalatedToLeadAt ? new Date(t.escalatedToLeadAt.getTime() + RESPONSE_WINDOW_MS) : null,
      })),
    },
  });
}

/** POST { taskIds }: Arun says "I'm on it", so these stay with him and do not go to Vineeth. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.id !== ESCALATION_LEAD_ID) return NextResponse.json({ error: 'Only Arun can answer an escalation.' }, { status: 403 });
  const parsed = z.object({ taskIds: z.array(z.string().min(1)).min(1).max(500) }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Pick the tasks.' }, { status: 400 });
  const r = await prisma.task.updateMany({ where: { id: { in: parsed.data.taskIds }, escalatedToLeadAt: { not: null }, OR: [{ escalatedToCeoAt: null }, { escalatedToCeoAt: { isSet: false } }] }, data: { escalationAckAt: new Date() } });
  return NextResponse.json({ data: { count: r.count } });
}
