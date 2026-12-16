import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { planMomSync } from '@/lib/momSync';

export const maxDuration = 60;

const bodySchema = z.object({
  rows: z.array(z.object({ id: z.string().min(1).max(80), status: z.string().max(200).default('') })).max(5000),
});

/**
 * Keeps the MOM Action Tracker sheet and the Desk's tasks in step (called by the n8n workflow, admin only).
 * Send the tracker's rows (ID + Status). The Desk marks as Done every MOM task whose row is closed in the tracker,
 * and answers with the rows to close in the tracker because their task was finished in the Desk.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Admins only' }, { status: 403 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const tasks = await prisma.task.findMany({
      where:  { momId: { not: null }, deletedAt: { isSet: false } },
      select: { id: true, humanId: true, momId: true, status: true, assigneeId: true, doneAt: true, closedAt: true, updatedAt: true },
    });
    const plan = planMomSync(
      parsed.data.rows,
      tasks.map((t) => ({ id: t.id, humanId: t.humanId, momId: t.momId as string, status: t.status, doneAt: t.doneAt ?? t.closedAt ?? t.updatedAt })),
    );

    const note = 'Marked done because this action point was closed in the MOM tracker.';
    for (const d of plan.toDesk) {
      await prisma.task.update({ where: { id: d.taskId }, data: { status: 'DONE', doneAt: new Date(), doneById: tasks.find((t) => t.id === d.taskId)?.assigneeId ?? null } });
      await prisma.comment.create({
        data: {
          taskId: d.taskId, authorId: user.id, bodyText: note,
          body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: note }] }] },
        },
      });
    }
    return NextResponse.json({ data: { momTasks: tasks.length, closedInDesk: plan.toDesk.map((d) => d.humanId), closeInTracker: plan.toSheet } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
