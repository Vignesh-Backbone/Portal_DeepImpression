import { STAFF } from '@/lib/staff';
import { prisma } from '@/lib/prisma';
import { loadLeaveYear, istMonth } from '@/lib/leaveBalance';
import { canSettle, cashOutAmount, round, settleBalance } from '@/lib/leavePolicy';

/** A problem with the request itself (safe to show to the admin). */
export class SettleError extends Error {}

export interface SettlementRow {
  userId:      string;
  name:        string;
  designation: string | null;
  basic:       number | null;   // monthly basic, null when no salary is set up
  carriedIn:   number;
  earned:      number;
  used:        number;
  closing:     number;          // balance at the end of the year
  settled:     null | { cashOut: number; carryForward: number; payMonth: number | null; payYear: number | null; settledAt: string };
  /** true once the cash-out has been published on a payslip */
  locked:      boolean;
}

export interface SettlementView {
  fiscalYear: number;
  canSettle:  boolean;
  payMonth:   number;
  payYear:    number;
  rows:       SettlementRow[];
}

/** Everyone's balance at the end of an accounting year, with what has already been decided. */
export async function loadSettlement(fiscalYear: number, now = new Date()): Promise<SettlementView> {
  const users = await prisma.user.findMany({
    where:   { isActive: true, ...STAFF, deletedAt: { isSet: false } },
    select:  { id: true, name: true, designation: true, salary: { select: { basic: true } } },
    orderBy: { name: 'asc' },
  });
  const end = { year: fiscalYear + 1, month: 3 };

  const rows: SettlementRow[] = [];
  for (const u of users) {
    const year = await loadLeaveYear(u.id, fiscalYear, end);
    const row  = await prisma.leaveBalance.findUnique({ where: { userId_year: { userId: u.id, year: fiscalYear } } });
    let locked = false;
    if (row?.settledAt && row.encashPayMonth && row.encashPayYear && (row.encashedDays ?? 0) > 0) {
      const slip = await prisma.payslip.findUnique({ where: { userId_month_year: { userId: u.id, month: row.encashPayMonth, year: row.encashPayYear } }, select: { status: true } });
      locked = slip?.status === 'PUBLISHED';
    }
    rows.push({
      userId: u.id, name: u.name, designation: u.designation, basic: u.salary?.basic ?? null,
      carriedIn: year.carriedForward, earned: year.accrued, used: year.used, closing: year.balance,
      settled: row?.settledAt
        ? { cashOut: round(row.encashedDays ?? 0), carryForward: round(year.balance - (row.encashedDays ?? 0)), payMonth: row.encashPayMonth ?? null, payYear: row.encashPayYear ?? null, settledAt: row.settledAt.toISOString() }
        : null,
      locked,
    });
  }
  return { fiscalYear, canSettle: canSettle(fiscalYear, istMonth(now)), payMonth: 4, payYear: fiscalYear + 1, rows };
}

export interface SettleInput {
  fiscalYear: number;
  payMonth:   number;
  payYear:    number;
  entries:    { userId: string; cashOutDays: number }[];
  adminId:    string;
}

export interface SettleOutcome {
  userId:       string;
  name:         string;
  cashOut:      number;
  carryForward: number;
  amount:       number;
  skipped?:     string;
}

/**
 * Applies the year-end choice for each person: the balance is recalculated here (the screen's number is never
 * trusted), the cash-out is capped at the balance, and what is left is carried into the next year.
 */
export async function settleYear(input: SettleInput, now = new Date()): Promise<SettleOutcome[]> {
  if (!canSettle(input.fiscalYear, istMonth(now))) throw new SettleError('The year can be settled from March onward.');
  if (input.payYear * 12 + input.payMonth < (input.fiscalYear + 1) * 12 + 3) throw new SettleError('Choose March or a later month to pay the cash-out in.');

  const end = { year: input.fiscalYear + 1, month: 3 };
  const out: SettleOutcome[] = [];

  for (const entry of input.entries) {
    const user = await prisma.user.findUnique({ where: { id: entry.userId }, select: { id: true, name: true, isActive: true, salary: { select: { basic: true } } } });
    if (!user?.isActive) continue;

    const year    = await loadLeaveYear(user.id, input.fiscalYear, end);
    const { cashOut, carryForward } = settleBalance(year.balance, entry.cashOutDays);
    const done: SettleOutcome = { userId: user.id, name: user.name, cashOut, carryForward, amount: 0 };

    if (cashOut > 0 && !user.salary) { out.push({ ...done, cashOut: 0, carryForward: 0, skipped: 'No salary is set up, so there is nothing to base the cash-out on.' }); continue; }

    // A cash-out already on a published payslip cannot be changed; neither can a new one be added to a published month.
    const prev = await prisma.leaveBalance.findUnique({ where: { userId_year: { userId: user.id, year: input.fiscalYear } } });
    const slipMonths = [
      cashOut > 0 ? { month: input.payMonth, year: input.payYear } : null,
      prev?.encashPayMonth && prev.encashPayYear && (prev.encashedDays ?? 0) > 0 ? { month: prev.encashPayMonth, year: prev.encashPayYear } : null,
    ].filter((m): m is { month: number; year: number } => !!m);
    let blocked = false;
    for (const m of slipMonths) {
      const slip = await prisma.payslip.findUnique({ where: { userId_month_year: { userId: user.id, month: m.month, year: m.year } }, select: { status: true } });
      if (slip?.status === 'PUBLISHED') blocked = true;
    }
    if (blocked) { out.push({ ...done, cashOut: 0, carryForward: 0, skipped: 'That payslip is already published, so the choice cannot be changed.' }); continue; }

    await prisma.leaveBalance.upsert({
      where:  { userId_year: { userId: user.id, year: input.fiscalYear } },
      update: { encashedDays: cashOut, encashPayMonth: cashOut > 0 ? input.payMonth : null, encashPayYear: cashOut > 0 ? input.payYear : null, settledAt: now, settledBy: input.adminId },
      create: { userId: user.id, year: input.fiscalYear, encashedDays: cashOut, encashPayMonth: cashOut > 0 ? input.payMonth : null, encashPayYear: cashOut > 0 ? input.payYear : null, settledAt: now, settledBy: input.adminId },
    });
    await prisma.leaveBalance.upsert({
      where:  { userId_year: { userId: user.id, year: input.fiscalYear + 1 } },
      update: { carriedForward: carryForward },
      create: { userId: user.id, year: input.fiscalYear + 1, carriedForward: carryForward },
    });
    out.push({ ...done, amount: user.salary ? cashOutAmount(cashOut, user.salary.basic) : 0 });
  }
  return out;
}
