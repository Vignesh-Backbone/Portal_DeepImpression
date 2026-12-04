import { NextRequest, NextResponse } from 'next/server';
import { requireFinance } from '@/lib/financeAccess';
import { payBody } from '@/lib/finance/schemas';
import { markPaid } from '@/lib/finance/recurring';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

/** "Paid": adds the payment to the ledger (once per renewal date) and moves the renewal on. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = payBody.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  try {
    const updated = await markPaid(id, { ...parsed.data, userId: user.id });
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await createAuditLog(user.id, 'RECURRING_MARKED_PAID', id, 'Subscription');
    return NextResponse.json({ data: updated });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Only an active')) return NextResponse.json({ error: e.message }, { status: 400 });
    return failure(e);
  }
}
