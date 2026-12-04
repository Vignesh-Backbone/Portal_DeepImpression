import { prisma } from '@/lib/prisma';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import {
  fiscalYearMonths, fiscalYearOf, isPoolType, istMonth, monthKey, simulateYear, MONTHLY_ACCRUAL, round,
  leaveEligibility, type LeaveEligibility, type YearMonth, type YearResult,
} from '@/lib/leavePolicy';

export { istMonth };

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export interface YearLeaveDays {
  /** Approved paid-leave days by "YYYY-MM" (days covered by an approved regularization are not leave). */
  pool: Record<string, number>;
  /** Approved loss-of-pay days by "YYYY-MM". */
  unpaid: Record<string, number>;
  /** Every counted working day of every approved leave, by leave and month (to tell which days end up unpaid). */
  perLeave: { leaveId: string; type: string; month: string; keys: string[] }[];
}

/** Approved leave days per month for one person across an accounting year. */
export async function leaveDaysForYear(userId: string, fiscalYear: number): Promise<YearLeaveDays> {
  const months = fiscalYearMonths(fiscalYear);
  const first  = months[0];
  const last   = months[11];
  const yearStart = new Date(Date.UTC(first.year, first.month - 1, 1));
  const yearEnd   = new Date(Date.UTC(last.year, last.month, 0));

  const [leaves, regs, holidayKeys] = await Promise.all([
    prisma.leave.findMany({ where: { userId, status: 'APPROVED', fromDate: { lte: yearEnd }, toDate: { gte: yearStart } } }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (prisma as any).attendanceRegularization.findMany({
      where: { userId, status: 'APPROVED', date: { gte: yearStart, lte: yearEnd } }, select: { date: true },
    }) as Promise<{ date: Date }[]>,
    getHolidayKeySet(yearStart, yearEnd),
  ]);
  const regularized = new Set(regs.map((r) => dayKey(r.date)));

  const out: YearLeaveDays = { pool: {}, unpaid: {}, perLeave: [] };
  for (const leave of leaves) {
    for (const ym of months) {
      const monthStart = new Date(Date.UTC(ym.year, ym.month - 1, 1));
      const monthEnd   = new Date(Date.UTC(ym.year, ym.month, 0));
      const from = leave.fromDate > monthStart ? new Date(leave.fromDate) : monthStart;
      const to   = leave.toDate   < monthEnd   ? new Date(leave.toDate)   : monthEnd;
      if (from > to) continue;
      // The working days (Monday to Saturday, not a company holiday, not a day covered by an approved regularization)
      const keys: string[] = [];
      for (let t = new Date(`${dayKey(from)}T12:00:00Z`); dayKey(t) <= dayKey(to); t = new Date(t.getTime() + 24 * 3600e3)) {
        const k = dayKey(t);
        if (t.getUTCDay() !== 0 && !holidayKeys.has(k) && !regularized.has(k)) keys.push(k);
      }
      const days = keys.length;
      if (!days) continue;
      out.perLeave.push({ leaveId: leave.id, type: leave.type, month: monthKey(ym), keys });
      const bucket = isPoolType(leave.type) ? out.pool : leave.type === 'LOP' ? out.unpaid : null;
      if (bucket) bucket[monthKey(ym)] = (bucket[monthKey(ym)] ?? 0) + days;
      // Comp-off, maternity and paternity are paid and never touch the balance.
    }
  }
  return out;
}

/** Who earns leave and from when: interns never, new joiners after probation, confirmed staff from the month they joined. */
export async function eligibilityFor(userId: string): Promise<LeaveEligibility | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { joiningDate: true, createdAt: true, designation: true, employmentStage: true, probationEndsOn: true },
  });
  return u ? leaveEligibility({ stage: u.employmentStage, designation: u.designation, joiningDate: u.joiningDate, createdAt: u.createdAt, probationEndsOn: u.probationEndsOn }) : null;
}

async function carriedForwardFor(userId: string, fiscalYear: number): Promise<number> {
  const row = await prisma.leaveBalance.findUnique({ where: { userId_year: { userId, year: fiscalYear } } });
  return Math.max(0, row?.carriedForward ?? 0);
}

export interface LeaveYearView extends YearResult {
  days:     YearLeaveDays;
  eligibility: LeaveEligibility | null;
  cashedOut: number;
}

/** One person's leave for an accounting year, counted up to `upTo`. */
export async function loadLeaveYear(userId: string, fiscalYear: number, upTo: YearMonth): Promise<LeaveYearView> {
  const [eligibility, carriedForward, days, row] = await Promise.all([
    eligibilityFor(userId),
    carriedForwardFor(userId, fiscalYear),
    leaveDaysForYear(userId, fiscalYear),
    prisma.leaveBalance.findUnique({ where: { userId_year: { userId, year: fiscalYear } } }),
  ]);
  const result = simulateYear({ fiscalYear, earnsFrom: eligibility ? (eligibility.earnsFrom ?? 'never') : 'never', carriedForward, taken: days.pool, upTo });
  return { ...result, days, eligibility, cashedOut: round(row?.encashedDays ?? 0) };
}

export interface LeaveSummary {
  fiscalYear:     number;
  monthlyAccrual: number;
  carriedForward: number;
  earnedSoFar:    number;
  used:           number;
  unpaid:         number;
  cashedOut:      number;
  available:      number;
  /** Who earns leave and why: shown on the Time Off page. */
  stage:          string;
  earnsFrom:      string | null; // "YYYY-MM"
  eligibilityNote: string;
}

/** What the person sees today: this accounting year, up to this month. */
export async function getLeaveSummary(userId: string, now = new Date()): Promise<LeaveSummary> {
  const ym   = istMonth(now);
  const fy   = fiscalYearOf(ym);
  const year = await loadLeaveYear(userId, fy, ym);
  return {
    fiscalYear: fy, monthlyAccrual: MONTHLY_ACCRUAL, carriedForward: year.carriedForward, earnedSoFar: year.accrued,
    used: year.used, unpaid: round(year.lop + sumOf(year.days.unpaid)), cashedOut: year.cashedOut, available: year.balance,
    stage: year.eligibility?.stage ?? 'CONFIRMED', earnsFrom: year.eligibility?.earnsFrom ? monthKey(year.eligibility.earnsFrom) : null,
    eligibilityNote: year.eligibility?.summary ?? '',
  };
}

const sumOf = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

export interface PayrollLeave {
  /** Paid-leave days taken this month. */
  leaveTakenDays:  number;
  /** Of those, covered by the balance. */
  leaveUsed:       number;
  /** Unpaid days this month: leave beyond the balance plus approved loss-of-pay leave. */
  lopDays:         number;
  /** Balance available this month before taking leave (after this month's credit). */
  availableBefore: number;
  /** Balance left at the end of the month. */
  balanceAfter:    number;
  /** Who earns leave and why (intern, probation, confirmed). */
  eligibilityNote: string;
}

/** The leave side of one payroll month, from the same rule the leave screens use. */
export async function payrollLeave(userId: string, month: number, year: number): Promise<PayrollLeave> {
  const ym = { year, month };
  const fy = fiscalYearOf(ym);
  const v  = await loadLeaveYear(userId, fy, ym);
  const m  = v.months.find((x) => x.year === year && x.month === month);
  const unpaid = v.days.unpaid[monthKey(ym)] ?? 0;
  const taken  = m?.taken ?? 0;
  const used   = m?.used ?? 0;
  const balanceAfter = m?.balanceEnd ?? v.balance;
  return {
    leaveTakenDays: taken, leaveUsed: used, lopDays: round((m?.lop ?? 0) + unpaid),
    availableBefore: round(balanceAfter + used), balanceAfter, eligibilityNote: v.eligibility?.summary ?? '',
  };
}

/** Days cashed out that are to be paid in this payroll month (set by the year-end settlement). */
export async function encashmentDueIn(userId: string, month: number, year: number): Promise<number> {
  const rows = await prisma.leaveBalance.findMany({ where: { userId, encashPayMonth: month, encashPayYear: year } });
  return round(rows.reduce((n, r) => n + (r.encashedDays ?? 0), 0));
}

/**
 * For each approved leave of one person in an accounting year: the days that end up unpaid. That is every day of a
 * Loss of Pay leave, plus the days of paid leave that the balance did not cover (the earliest days are the paid ones).
 */
export async function unpaidDaysByLeave(userId: string, fiscalYear: number): Promise<Map<string, string[]>> {
  const last = fiscalYearMonths(fiscalYear)[11];
  const v = await loadLeaveYear(userId, fiscalYear, last);
  const out = new Map<string, string[]>();
  const add = (leaveId: string, key: string) => out.set(leaveId, [...(out.get(leaveId) ?? []), key]);

  for (const m of v.months) {
    const mk = monthKey(m);
    const poolDays = v.days.perLeave
      .filter((l) => isPoolType(l.type) && l.month === mk)
      .flatMap((l) => l.keys.map((k) => ({ leaveId: l.leaveId, key: k })))
      .sort((a, b) => a.key.localeCompare(b.key));
    const paid = Math.floor(m.used);
    poolDays.forEach((d, i) => { if (i >= paid) add(d.leaveId, d.key); });
  }
  for (const l of v.days.perLeave) if (l.type === 'LOP') for (const k of l.keys) add(l.leaveId, k);
  return out;
}

/** Attaches `unpaidDays` (yyyy-MM-dd) to approved leaves. Used by the leave lists and the team calendar. */
export async function withUnpaidDays<T extends { id: string; userId: string; status: string; fromDate: Date | string; toDate: Date | string }>(leaves: T[]): Promise<(T & { unpaidDays: string[] })[]> {
  const cache = new Map<string, Map<string, string[]>>();
  const years = (l: T) => [...new Set([fiscalYearOf(istMonth(new Date(l.fromDate))), fiscalYearOf(istMonth(new Date(l.toDate)))])];
  for (const l of leaves) {
    if (l.status !== 'APPROVED') continue;
    for (const fy of years(l)) {
      const k = `${l.userId}|${fy}`;
      if (!cache.has(k)) cache.set(k, await unpaidDaysByLeave(l.userId, fy));
    }
  }
  return leaves.map((l) => ({
    ...l,
    unpaidDays: l.status === 'APPROVED' ? years(l).flatMap((fy) => cache.get(`${l.userId}|${fy}`)?.get(l.id) ?? []).sort() : [],
  }));
}
