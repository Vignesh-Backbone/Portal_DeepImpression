import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { ledgerCreate } from '@/lib/finance/schemas';
import { saveLedgerEntry } from '@/lib/finance/ledger';
import { categoryTotals, totalsOf } from '@/lib/finance/ledgerMath';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

/** ?month=yyyy-MM (blank = all), ?direction=IN|OUT, ?category=...  Newest first, with totals. Read from the index. */
export async function GET(req: NextRequest) {
  const { error } = await requireFinance('finance');
  if (error) return error;
  const sp = req.nextUrl.searchParams;
  const month = sp.get('month'), direction = sp.get('direction'), category = sp.get('category');

  const where = {
    ...(month && /^\d{4}-\d{2}$/.test(month) ? { date: { gte: `${month}-01`, lte: `${month}-31` } } : {}),
    ...(direction === 'IN' || direction === 'OUT' ? { direction } : {}),
    ...(category ? { category } : {}),
  };
  const entries = await prisma.ledgerEntry.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 3000 });
  return NextResponse.json({ data: { entries, totals: totalsOf(entries), byCategory: categoryTotals(entries, direction === 'IN' ? 'IN' : 'OUT') } });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = ledgerCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  try {
    const e = await saveLedgerEntry({ ...parsed.data, source: 'MANUAL', createdById: user.id });
    await createAuditLog(user.id, 'LEDGER_CREATED', e.id, 'LedgerEntry');
    return NextResponse.json({ data: e }, { status: 201 });
  } catch (err) { return failure(err); }
}
