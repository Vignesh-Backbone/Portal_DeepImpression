import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { amazonScopeOf, canSeeClient } from '@/lib/amazon/access';

// GET - the Amazon approvers of clients you may see (?clientId for one)
// PUT - set one client's approvers (admin): { clientId, userIds }. Approvers apply and undo Amazon changes.

export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const clientId = req.nextUrl.searchParams.get('clientId');
  const scope = await amazonScopeOf(user);
  const rows = await prisma.amazonApprover.findMany({ where: clientId ? { clientId } : {} });
  const visible = rows.filter((r) => canSeeClient(scope, r.clientId));
  const people = await prisma.user.findMany({ where: { id: { in: visible.map((r) => r.userId) } }, select: { id: true, name: true } });
  const names = new Map(people.map((p) => [p.id, p.name]));
  const byClient = new Map<string, { userId: string; name: string | null }[]>();
  for (const r of visible) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), { userId: r.userId, name: names.get(r.userId) ?? null }]);
  return NextResponse.json({ data: [...byClient].map(([id, approvers]) => ({ clientId: id, approvers })) });
}

const schema = z.object({ clientId: z.string().min(1), userIds: z.array(z.string().min(1)).max(20) });

export async function PUT(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send { clientId, userIds: [...] }' }, { status: 400 });
  const { clientId, userIds } = parsed.data;
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } });
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  const people = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  if (people.length !== new Set(userIds).size) return NextResponse.json({ error: 'Some user ids were not found (use list_employees).' }, { status: 400 });

  const before = (await prisma.amazonApprover.findMany({ where: { clientId }, select: { userId: true } })).map((r) => r.userId);
  await prisma.amazonApprover.deleteMany({ where: { clientId, userId: { notIn: userIds } } });
  for (const id of userIds) {
    if (!before.includes(id)) await prisma.amazonApprover.create({ data: { clientId, userId: id, addedById: user.id } });
  }
  await createAuditLog(user.id, 'AMAZON_APPROVERS_SET', clientId, 'Client', { approvers: { before, after: userIds } });
  return NextResponse.json({ data: { clientId, clientName: client.name, approvers: people } });
}
