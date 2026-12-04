import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { saveLedgerEntry } from '@/lib/finance/ledger';
import { updateRecurring } from '@/lib/finance/recurring';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

/**
 * Moves anything entered before the Drive version into it: old expenses become ledger entries (each saved to Drive,
 * then removed from the old list), and old subscriptions get their file on Drive.
 */
export async function POST() {
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  try {
    let expenses = 0, recurring = 0;
    for (const e of await prisma.expense.findMany({ take: 500 })) {
      await saveLedgerEntry({
        date: e.date, direction: 'OUT', amount: e.amount, gst: e.gst, category: e.category, party: e.vendor, note: e.note, method: e.paymentMethod,
        source: e.subscriptionId ? 'RECURRING' : 'MANUAL', refId: e.subscriptionId, createdById: e.createdById,
      }, `legacy:${e.id}`);
      await prisma.expense.delete({ where: { id: e.id } });
      expenses++;
    }
    for (const s of await prisma.subscription.findMany({ where: { OR: [{ fileId: null }, { fileId: { isSet: false } }] }, take: 500 })) {
      await updateRecurring(s.id, {});
      recurring++;
    }
    await createAuditLog(user.id, 'FINANCE_LEGACY_IMPORTED', 'legacy', 'Finance', { Moved: { before: null, after: `${expenses} expenses, ${recurring} regular payments` } });
    return NextResponse.json({ data: { expenses, recurring } });
  } catch (e) { return failure(e); }
}
