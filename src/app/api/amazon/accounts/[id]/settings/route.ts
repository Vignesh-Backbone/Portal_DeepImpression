import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { canManageClient } from '@/lib/clientAccess';

const schema = z.object({ targetAcos: z.number().min(1).max(200).nullable() });

// ── PATCH - an account's target ACOS (%), used by the suggestions ─────────────
// Admins, and the account lead (KAM) of the client the account is linked to.

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'targetAcos must be a percentage between 1 and 200, or null.' }, { status: 400 });

  const account = await prisma.amazonAdAccount.findUnique({ where: { id }, include: { client: { select: { accountLeadId: true } } } });
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!canManageClient(user, { accountLeadId: account.client?.accountLeadId ?? null })) {
    return NextResponse.json({ error: 'Only an admin or this client\'s account lead can set the target ACOS.' }, { status: 403 });
  }
  const targetAcos = parsed.data.targetAcos === null ? null : Math.round(parsed.data.targetAcos * 10) / 10;
  await prisma.amazonAdAccount.update({ where: { id }, data: { targetAcos } });
  await createAuditLog(user.id, 'AMAZON_TARGET_ACOS', id, 'AmazonAdAccount', { targetAcos: { before: account.targetAcos, after: targetAcos } });
  return NextResponse.json({ data: { id, targetAcos } });
}
