import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { CASE_PLATFORMS, ageDays, type CaseUpdate } from '@/lib/brandCases';
import { caseClients, caseTask, opsPeople } from '@/lib/brandCasesServer';

const Body = z.object({
  clientId: z.string().min(1), brand: z.string().trim().max(80).optional().nullable(),
  platform: z.enum(CASE_PLATFORMS), caseId: z.string().trim().min(2, 'Enter the case ID from the marketplace.').max(60),
  subject: z.string().trim().min(3, 'Add a short subject.').max(160), details: z.string().trim().max(4000).optional().nullable(),
  priority: z.enum(['NORMAL', 'HIGH']).default('NORMAL'), showClient: z.boolean().default(true),
  assigneeIds: z.array(z.string().min(1)).max(10).default([]),
});

/** GET: cases this person may see. ?clientId= narrows to one client, ?open=1 to open ones. */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const allowed = await caseClients(user), sp = req.nextUrl.searchParams, clientId = sp.get('clientId');
  // Besides their brands' cases, everyone sees the cases they are assigned to.
  const mine = { assigneeIds: { has: user.id } };
  const scope = clientId ? (allowed && !allowed.includes(clientId) ? { clientId, ...mine } : { clientId }) : allowed ? { OR: [{ clientId: { in: allowed } }, mine] } : {};
  const where = { ...scope, ...(sp.get('open') === '1' ? { status: { notIn: ['RESOLVED', 'CLOSED'] } } : {}) };
  const rows = await prisma.brandCase.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 });
  const [clients, people, tasks] = await Promise.all([
    prisma.client.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.clientId))] } }, select: { id: true, name: true, accountLead: { select: { name: true } } } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.raisedById, ...r.assigneeIds]))] } }, select: { id: true, name: true } }),
    prisma.task.findMany({ where: { id: { in: rows.map((r) => r.taskId).filter((x): x is string => !!x) } }, select: { id: true, humanId: true, status: true } }),
  ]);
  const staff = await prisma.user.findMany({ where: { isActive: true, OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  const pick = await prisma.client.findMany({ where: { status: 'ACTIVE', ...(allowed ? { id: { in: allowed } } : {}) }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  const cl = new Map(clients.map((c) => [c.id, c])), pp = new Map(people.map((p) => [p.id, p.name])), tk = new Map(tasks.map((t) => [t.id, t]));
  return NextResponse.json({
    data: {
      canRaise: allowed === null || allowed.length > 0, clients: pick, staff,
      items: rows.map((r) => ({
        id: r.id, clientId: r.clientId, client: cl.get(r.clientId)?.name ?? '—', kam: cl.get(r.clientId)?.accountLead?.name ?? null,
        brand: r.brand, platform: r.platform, caseId: r.caseId, subject: r.subject, details: r.details, status: r.status, priority: r.priority,
        showClient: r.showClient, assigneeIds: r.assigneeIds, assignees: r.assigneeIds.map((id) => pp.get(id) ?? '—'), raisedBy: pp.get(r.raisedById) ?? '—', createdAt: r.createdAt, resolvedAt: r.resolvedAt, age: ageDays(r.createdAt, r.resolvedAt),
        task: r.taskId && tk.get(r.taskId) ? tk.get(r.taskId) : null, updates: (r.updates as unknown as CaseUpdate[]) ?? [],
      })),
    },
  });
}

/** POST: raise a case for a brand. Makes a task for the brand's KAM and tells Operations. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the case.' }, { status: 400 });
  const d = parsed.data, allowed = await caseClients(user);
  if (allowed && !allowed.includes(d.clientId)) return NextResponse.json({ error: 'You can raise cases only for your own brands.' }, { status: 403 });
  const client = await prisma.client.findUnique({ where: { id: d.clientId }, select: { id: true, name: true } });
  if (!client) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
  if (await prisma.brandCase.count({ where: { clientId: d.clientId, platform: d.platform, caseId: d.caseId } })) return NextResponse.json({ error: `Case ${d.caseId} on ${d.platform} is already logged for ${client.name}.` }, { status: 409 });

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } }), name = me?.name ?? 'Someone';
  const first: CaseUpdate = { at: new Date().toISOString(), byId: user.id, byName: name, text: 'Case raised.', status: 'OPEN', client: true };
  const c = await prisma.brandCase.create({ data: { ...d, brand: d.brand || null, details: d.details || null, raisedById: user.id, updates: [first] as unknown as object } });
  try {
    const task = await caseTask(c, user.id, name);
    await prisma.brandCase.update({ where: { id: c.id }, data: { taskId: task.id } });
  } catch (e) { console.error('case task failed', c.id, e); }
  const assigned = [...new Set(d.assigneeIds)].filter((id) => id !== user.id);
  await Promise.all(assigned.map((id) => createNotification(id, 'TASK_ASSIGNED', `Case assigned to you: ${client.name}`, `${d.platform} ${d.caseId}: ${d.subject} (by ${name})`, `/cases?case=${c.id}`)));
  const ops = (await opsPeople()).filter((id) => id !== user.id && !assigned.includes(id));
  await Promise.all(ops.map((id) => createNotification(id, 'TASK_ASSIGNED', `Case raised for ${client.name}`, `${d.platform} ${d.caseId}: ${d.subject} (by ${name})`, `/cases?case=${c.id}`, { email: false })));
  return NextResponse.json({ data: { id: c.id } }, { status: 201 });
}
