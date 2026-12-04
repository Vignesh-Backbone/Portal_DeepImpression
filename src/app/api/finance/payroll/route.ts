import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { saveLedgerEntry } from '@/lib/finance/ledger';
import { lastMonths } from '@/lib/finance/ledgerMath';
import { failure, storeProblem } from '@/lib/finance/guard';
import { istDayKey } from '@/lib/recurringSchedule';
import { createAuditLog } from '@/lib/audit';

const idFor = (month: string) => `payroll:${month}`;
const lastDayOf = (month: string) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

/** The last 12 months: what published payslips add up to, and whether that is already in the ledger. */
export async function GET() {
  const { error } = await requireFinance('finance');
  if (error) return error;
  const months = lastMonths(istDayKey(), 12);
  const slips = await prisma.payslip.findMany({ where: { status: 'PUBLISHED', year: { gte: Number(months[0].slice(0, 4)) } }, select: { month: true, year: true, totalNetPay: true } });
  const recorded = await prisma.ledgerEntry.findMany({ where: { id: { in: months.map(idFor) } }, select: { id: true, amount: true } });
  return NextResponse.json({
    data: months.map((m) => {
      const [y, mo] = m.split('-').map(Number);
      const mine = slips.filter((s) => s.year === y && s.month === mo);
      const rec = recorded.find((r) => r.id === idFor(m));
      return { month: m, employees: mine.length, total: Math.round(mine.reduce((n, s) => n + s.totalNetPay, 0) * 100) / 100, recorded: rec?.amount ?? null };
    }).filter((r) => r.employees > 0 || r.recorded != null),
  });
}

/** Adds (or refreshes) one month's salaries in the ledger from the published payslips. The same month is never counted twice. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose a month.' }, { status: 400 });
  const [y, mo] = parsed.data.month.split('-').map(Number);

  const slips = await prisma.payslip.findMany({ where: { status: 'PUBLISHED', year: y, month: mo }, select: { totalNetPay: true } });
  if (!slips.length) return NextResponse.json({ error: 'No payslips have been published for that month yet.' }, { status: 400 });
  const total = Math.round(slips.reduce((n, s) => n + s.totalNetPay, 0) * 100) / 100;
  if (!(total > 0)) return NextResponse.json({ error: 'The payslips for that month add up to nothing.' }, { status: 400 });

  try {
    const e = await saveLedgerEntry({
      date: lastDayOf(parsed.data.month), direction: 'OUT', amount: total, category: 'Salaries & stipends', party: 'Payroll',
      note: `${slips.length} payslip${slips.length === 1 ? '' : 's'} for ${parsed.data.month}`, source: 'PAYROLL', refId: parsed.data.month, createdById: user.id,
    }, idFor(parsed.data.month));
    await createAuditLog(user.id, 'LEDGER_PAYROLL_RECORDED', e.id, 'LedgerEntry');
    return NextResponse.json({ data: e }, { status: 201 });
  } catch (err) { return failure(err); }
}
