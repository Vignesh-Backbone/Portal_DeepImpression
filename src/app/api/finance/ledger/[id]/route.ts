import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { ledgerUpdate } from '@/lib/finance/schemas';
import { deleteLedgerEntry, updateLedgerEntry } from '@/lib/finance/ledger';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = ledgerUpdate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const before = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const updated = await updateLedgerEntry(id, parsed.data);
    await createAuditLog(user.id, 'LEDGER_UPDATED', id, 'LedgerEntry', { Amount: { before: before.amount, after: updated.amount } });
    return NextResponse.json({ data: updated });
  } catch (e) { return failure(e); }
}

export async function DELETE(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    await deleteLedgerEntry(id);
    await createAuditLog(user.id, 'LEDGER_DELETED', id, 'LedgerEntry', { Entry: { before: `${row.date} ${row.direction} ${row.category} ${row.amount}`, after: null } });
    return NextResponse.json({ data: { ok: true } });
  } catch (e) { return failure(e); }
}
