import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canManageClient } from '@/lib/clientAccess';
import { createAuditLog } from '@/lib/audit';
import { UNANSWERED } from '@/lib/approvalRequestsServer';

/** DELETE — withdraw a request that has not been answered. The link stops working; the record stays. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const r = await prisma.approvalRequest.findUnique({ where: { id }, select: { id: true, clientId: true, createdById: true } });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const client = await prisma.client.findUnique({ where: { id: r.clientId }, select: { accountLeadId: true } });
  // the person who sent it, the account lead and admins may withdraw it
  if (!client || (r.createdById !== user.id && !canManageClient(user, client))) return NextResponse.json({ error: 'Only the person who sent it, the account lead or an admin can withdraw this.' }, { status: 403 });
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });

  const done = await prisma.approvalRequest.updateMany({ where: { id, ...UNANSWERED }, data: { revokedAt: new Date() } });
  if (done.count === 0) return NextResponse.json({ error: 'It was already answered or withdrawn.' }, { status: 409 });
  await createAuditLog(user.id, 'APPROVAL_REQUEST_REVOKED', id, 'ApprovalRequest');
  return NextResponse.json({ data: { ok: true } });
}
