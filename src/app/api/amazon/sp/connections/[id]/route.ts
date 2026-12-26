import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { checkSellerConnection } from '@/lib/amazon/sp/connection';

type Ctx = { params: Promise<{ id: string }> };

// ── POST - test one seller connection against Amazon (admin) ──────────────────
export async function POST(_req: NextRequest, { params }: Ctx) {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    const { id } = await params;
    if (!(await prisma.amazonSellerConnection.findUnique({ where: { id }, select: { id: true } }))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ data: await checkSellerConnection(id) });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// ── PATCH { clientId } - link a seller account to a client, or unlink it (admin) ──
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({})) as { clientId?: unknown };
    const clientId = typeof body.clientId === 'string' && body.clientId ? body.clientId : null;
    const row = await prisma.amazonSellerConnection.findUnique({ where: { id }, select: { clientId: true } });
    if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (clientId && !(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
    await prisma.amazonSellerConnection.update({ where: { id }, data: { clientId } });
    await createAuditLog(user.id, 'AMAZON_SELLER_LINKED', id, 'AmazonSellerConnection', { clientId: { before: row.clientId, after: clientId } });
    return NextResponse.json({ data: { success: true } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// ── DELETE - forget a seller connection: Desk stops using it and deletes its tokens (admin) ──
// The brand can also withdraw the authorisation itself in Seller Central > Manage Your Apps.
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const { id } = await params;
    const removed = (await prisma.amazonSellerConnection.deleteMany({ where: { id } })).count > 0;
    if (removed) await createAuditLog(user.id, 'AMAZON_SELLER_DISCONNECTED', id, 'AmazonSellerConnection');
    return NextResponse.json({ data: { success: true, removed } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
