import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { Role } from '@prisma/client';
import { requireAuth } from '@/lib/requireAuth';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { LINK_DAYS_DEFAULT, approvalUrl, linkState, newToken } from '@/lib/approvalLinks';

type Params = { params: Promise<{ id: string }> };

async function loadTask(id: string, userId: string, role: Role) {
  const task = await prisma.task.findUnique({
    where:  { id },
    select: { id: true, deletedAt: true, status: true, assigneeId: true, reporterId: true, isPrivate: true, participants: { select: { userId: true } } },
  });
  if (!task || task.deletedAt || !canViewTask(task, await taskViewer({ id: userId, role }))) return null;
  return task;
}

/** GET — the approval links made for this task (never the tokens themselves). */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await loadTask(id, user.id, user.role))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const links = await prisma.clientApprovalLink.findMany({ where: { taskId: id }, orderBy: { createdAt: 'desc' }, take: 20 });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(links.map((l) => l.createdById))] } }, select: { id: true, name: true } });
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  return NextResponse.json({
    data: links.map((l) => ({
      id: l.id, sentTo: l.sentTo, createdAt: l.createdAt, expiresAt: l.expiresAt, decidedAt: l.decidedAt,
      feedback: l.feedback, state: linkState(l), createdBy: nameOf.get(l.createdById) ?? null,
    })),
  });
}

const createSchema = z.object({
  sentTo: z.string().trim().max(120).optional(),
  days:   z.number().int().min(1).max(60).optional(),
});

/** POST — make a new link. The full link is returned once, here, and never again. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const task = await loadTask(id, user.id, user.role);
  if (!task) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (task.status === 'CLOSED') return NextResponse.json({ error: 'This task is closed.' }, { status: 400 });

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const { token, hash } = newToken();
  const days = parsed.data.days ?? LINK_DAYS_DEFAULT;
  const link = await prisma.clientApprovalLink.create({
    data: { tokenHash: hash, taskId: id, createdById: user.id, sentTo: parsed.data.sentTo || null, expiresAt: new Date(Date.now() + days * 86_400_000), decision: null, decidedAt: null, revokedAt: null, feedback: null },
  });
  return NextResponse.json({ data: { id: link.id, url: approvalUrl(token), expiresAt: link.expiresAt } }, { status: 201 });
}

/** DELETE ?linkId=… — stop a link from working. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await loadTask(id, user.id, user.role))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const linkId = req.nextUrl.searchParams.get('linkId');
  if (!linkId) return NextResponse.json({ error: 'linkId is required' }, { status: 400 });
  await prisma.clientApprovalLink.updateMany({ where: { id: linkId, taskId: id, AND: [{ OR: [{ decision: null }, { decision: { isSet: false } }] }, { OR: [{ revokedAt: null }, { revokedAt: { isSet: false } }] }] }, data: { revokedAt: new Date() } });
  return NextResponse.json({ data: { ok: true } });
}
