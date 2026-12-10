import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { CASE_PLATFORMS, CASE_STATUSES, CASE_STATUS_TEXT, isClosed, type CaseUpdate } from '@/lib/brandCases';
import { caseClients, noteOnTask } from '@/lib/brandCasesServer';

type Params = { params: Promise<{ id: string }> };
const Body = z.object({
  text: z.string().trim().max(2000).default(''), status: z.enum(CASE_STATUSES).optional(),
  client: z.boolean().default(false), showClient: z.boolean().optional(), platform: z.enum(CASE_PLATFORMS).optional(),
}).refine((b) => b.text || b.status || b.showClient !== undefined || b.platform, { message: 'Write an update or change the status.' });

/** PATCH: add an update to a case and/or change its status. The update also goes on the KAM's task. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the update.' }, { status: 400 });
  const c = await prisma.brandCase.findUnique({ where: { id } });
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const allowed = await caseClients(user);
  if (allowed && !allowed.includes(c.clientId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { text, status, client, showClient, platform } = parsed.data, me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } }), name = me?.name ?? 'Someone';
  const changed = status && status !== c.status;
  const updates = (c.updates as unknown as CaseUpdate[]) ?? [];
  if (text || changed) updates.push({ at: new Date().toISOString(), byId: user.id, byName: name, text: text || `Status: ${CASE_STATUS_TEXT[status!]}.`, ...(changed ? { status } : {}), client });
  await prisma.brandCase.update({
    where: { id },
    data: {
      updates: updates as unknown as object,
      ...(changed ? { status, resolvedAt: isClosed(status!) ? (c.resolvedAt ?? new Date()) : null } : {}),
      ...(showClient !== undefined ? { showClient } : {}),
      ...(platform ? { platform } : {}),
    },
  });
  if (text || changed) {
    const line = `Case ${c.caseId} (${c.platform})${changed ? ` is now ${CASE_STATUS_TEXT[status!]}` : ''}${text ? `: ${text}` : '.'}`;
    await noteOnTask(c.taskId, user.id, line);
    const tell = new Set<string>([c.raisedById]);
    const lead = (await prisma.client.findUnique({ where: { id: c.clientId }, select: { accountLeadId: true } }))?.accountLeadId;
    if (lead) tell.add(lead);
    tell.delete(user.id);
    await Promise.all([...tell].map((u) => createNotification(u, 'TASK_ASSIGNED', `Case update: ${c.caseId}`, line, `/cases?case=${c.id}`, { email: false })));
  }
  return NextResponse.json({ data: { ok: true } });
}
