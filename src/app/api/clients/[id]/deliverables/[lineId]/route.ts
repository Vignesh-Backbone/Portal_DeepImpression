import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';
import { deliverableSchema } from '@/lib/clientRules';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = deliverableSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const done = await prisma.clientDeliverable.updateMany({ where: { id: lineId, clientId: id }, data: parsed.data });
  if (done.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ data: { ok: true } });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  await prisma.clientDeliverable.deleteMany({ where: { id: lineId, clientId: id } });
  return NextResponse.json({ data: { ok: true } });
}
