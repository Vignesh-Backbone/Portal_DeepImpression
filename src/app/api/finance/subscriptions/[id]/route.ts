import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { subscriptionUpdate } from '@/lib/finance/schemas';
import { deleteRecurring, updateRecurring } from '@/lib/finance/recurring';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = subscriptionUpdate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const before = await prisma.subscription.findUnique({ where: { id } });
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const updated = await updateRecurring(id, parsed.data);
    await createAuditLog(user.id, 'RECURRING_UPDATED', id, 'Subscription', { Status: { before: before.status, after: updated?.status }, Amount: { before: before.amount, after: updated?.amount } });
    return NextResponse.json({ data: updated });
  } catch (e) { return failure(e); }
}

export async function DELETE(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const s = await prisma.subscription.findUnique({ where: { id } });
  if (!s) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    await deleteRecurring(id);
    await createAuditLog(user.id, 'RECURRING_DELETED', id, 'Subscription', { Payment: { before: s.name, after: null } });
    return NextResponse.json({ data: { ok: true } });
  } catch (e) { return failure(e); }
}
