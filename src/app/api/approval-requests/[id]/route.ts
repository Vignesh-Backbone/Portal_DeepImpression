import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canManageClient, forbidden } from '@/lib/clientAccess';
import { createAuditLog } from '@/lib/audit';
import { UNANSWERED } from '@/lib/approvalRequestsServer';

/** DELETE — withdraw a request that has not been answered. The link stops working; the record stays. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const r = await prisma.approvalRequest.findUnique({ where: { id }, select: { id: true, clientId: true } });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const client = await prisma.client.findUnique({ where: { id: r.clientId }, select: { accountLeadId: true } });
  if (!client || !canManageClient(user, client)) return forbidden();
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });

  const done = await prisma.approvalRequest.updateMany({ where: { id, ...UNANSWERED }, data: { revokedAt: new Date() } });
  if (done.count === 0) return NextResponse.json({ error: 'It was already answered or withdrawn.' }, { status: 409 });
  await createAuditLog(user.id, 'APPROVAL_REQUEST_REVOKED', id, 'ApprovalRequest');
  return NextResponse.json({ data: { ok: true } });
}
