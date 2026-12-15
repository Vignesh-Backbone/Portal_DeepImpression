import { prisma } from '@/lib/prisma';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import {
  fiscalYearMonths, fiscalYearOf, isPoolType, istMonth, monthKey, simulateYear, round, usesNewPolicy,
  allowanceFor, availableAfter, simulateCalendarYear, NEW_POLICY_YEAR, POOL_TYPES, POOL_LABELS, POOL_SHORT,
  leaveEligibility, type LeaveEligibility, type YearMonth, type YearResult, type CalendarYearResult, type LeaveDay, type PoolType,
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

/** Approved leave days per month for one person across an old-rule accounting year (months up to December 2026). */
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
      if (usesNewPolicy(ym)) continue; // from January 2027 the new rule counts it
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

// ── The rule from 1 January 2027 ─────────────────────────────────────────────

export interface CalendarYearView extends CalendarYearResult {
  /** Approved loss-of-pay days by "YYYY-MM", and their day keys by leave. */
  lop: Record<string, number>;
  lopKeys: Map<string, string[]>;
}

/** One person's leave for a calendar year (2027 on), counted up to `upTo`. */
export async function loadCalendarYear(userId: string, year: number, upTo?: YearMonth): Promise<CalendarYearView> {
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd   = new Date(Date.UTC(year, 11, 31));
  const [user, leaves, regs, holidayKeys] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { joiningDate: true, createdAt: true } }),
    prisma.leave.findMany({ where: { userId, status: 'APPROVED', fromDate: { lte: yearEnd }, toDate: { gte: yearStart } } }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (prisma as any).attendanceRegularization.findMany({
      where: { userId, status: 'APPROVED', date: { gte: yearStart, lte: yearEnd } }, select: { date: true },
    }) as Promise<{ date: Date }[]>,
    getHolidayKeySet(yearStart, yearEnd),
  ]);
  const regularized = new Set(regs.map((r) => dayKey(r.date)));
  const firstKey = dayKey(yearStart), lastKey = dayKey(yearEnd);

  const days: LeaveDay[] = [];
  const lop: Record<string, number> = {};
  const lopKeys = new Map<string, string[]>();
  for (const leave of leaves) {
    const from = dayKey(leave.fromDate) < firstKey ? firstKey : dayKey(leave.fromDate);
    const to   = dayKey(leave.toDate)   > lastKey  ? lastKey  : dayKey(leave.toDate);
    for (let t = new Date(`${from}T12:00:00Z`); dayKey(t) <= to; t = new Date(t.getTime() + 24 * 3600e3)) {
      const k = dayKey(t);
      if (t.getUTCDay() === 0 || holidayKeys.has(k) || regularized.has(k)) continue;
      if (isPoolType(leave.type)) days.push({ key: k, type: leave.type, leaveId: leave.id });
      else if (leave.type === 'LOP') {
        lop[k.slice(0, 7)] = (lop[k.slice(0, 7)] ?? 0) + 1;
        lopKeys.set(leave.id, [...(lopKeys.get(leave.id) ?? []), k]);
      }
      // Comp-off, maternity and paternity are paid and never touch a balance.
    }
  }
  const joined = user ? (user.joiningDate ?? user.createdAt) : null;
  const result = simulateCalendarYear({ year, allowance: allowanceFor(year, joined), days, upTo });
  return { ...result, lop, lopKeys };
}

export interface LeavePoolView { type: PoolType; label: string; short: string; allowance: number; used: number; unpaid: number; available: number }

export interface LeaveSummary {
  /** The calendar year shown (before 2027 this is the first year of the new rule). */
  year:      number;
  pools:     LeavePoolView[];
  available: number;
  used:      number;
  /** Days that were unpaid: beyond a balance, plus approved loss-of-pay leave. */
  unpaid:    number;
  /** Set before 1 January 2027: when the balances start. */
  startsOn:  string | null;
}

/** What the person sees today: this calendar year (before 2027: the year 2027, which starts on 1 January). */
export async function getLeaveSummary(userId: string, now = new Date()): Promise<LeaveSummary> {
  const ym   = istMonth(now);
  const year = Math.max(ym.year, NEW_POLICY_YEAR);
  const v    = await loadCalendarYear(userId, year);
  const pools = POOL_TYPES.map((t) => ({ type: t, label: POOL_LABELS[t], short: POOL_SHORT[t], ...v.pools[t] }));
  return {
    year, pools,
    available: round(pools.reduce((n, p) => n + p.available, 0)),
    used:      round(pools.reduce((n, p) => n + p.used, 0)),
    unpaid:    round(pools.reduce((n, p) => n + p.unpaid, 0) + sumOf(v.lop)),
    startsOn:  ym.year < NEW_POLICY_YEAR ? `${NEW_POLICY_YEAR}-01-01` : null,
  };
}

const sumOf = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

export interface PayrollLeave {
  /** Paid-leave days taken this month. */
  leaveTakenDays:  number;
  /** Of those, covered by a balance. */
  leaveUsed:       number;
  /** Unpaid days this month: leave beyond a balance plus approved loss-of-pay leave. */
  lopDays:         number;
  /** Paid leave available this month before taking leave. */
  availableBefore: number;
  /** Paid leave left at the end of the month. */
  balanceAfter:    number;
  /** A note for the payroll screen (old rule only: intern, probation, confirmed). */
  eligibilityNote: string;
}

/** The leave side of one payroll month, from the same rule the leave screens use. */
export async function payrollLeave(userId: string, month: number, year: number): Promise<PayrollLeave> {
  const ym = { year, month };
  const mk = monthKey(ym);
  if (usesNewPolicy(ym)) {
    const v = await loadCalendarYear(userId, year, ym);
    const m = v.months[mk] ?? { taken: 0, used: 0, lop: 0 };
    const balanceAfter = availableAfter(v, mk);
    return {
      leaveTakenDays: m.taken, leaveUsed: m.used, lopDays: round(m.lop + (v.lop[mk] ?? 0)),
      availableBefore: round(balanceAfter + m.used), balanceAfter, eligibilityNote: '',
    };
  }
  // Up to December 2026: the old rule.
  const fy = fiscalYearOf(ym);
  const v  = await loadLeaveYear(userId, fy, ym);
  const m  = v.months.find((x) => x.year === year && x.month === month);
  const unpaid = v.days.unpaid[mk] ?? 0;
  const used   = m?.used ?? 0;
  const balanceAfter = m?.balanceEnd ?? v.balance;
  return {
    leaveTakenDays: m?.taken ?? 0, leaveUsed: used, lopDays: round((m?.lop ?? 0) + unpaid),
    availableBefore: round(balanceAfter + used), balanceAfter, eligibilityNote: v.eligibility?.summary ?? '',
  };
}

/**
 * Old rule: for each approved leave of one person in an accounting year, the days that end up unpaid. That is every
 * day of a Loss of Pay leave, plus the days of paid leave that the balance did not cover (the earliest are paid).
 */
async function legacyUnpaidDaysByLeave(userId: string, fiscalYear: number): Promise<Map<string, string[]>> {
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

/** New rule: the unpaid days of each leave in a calendar year. */
async function calendarUnpaidDaysByLeave(userId: string, year: number): Promise<Map<string, string[]>> {
  const v = await loadCalendarYear(userId, year);
  const out = new Map(v.unpaidByLeave);
  for (const [id, keys] of v.lopKeys) out.set(id, [...(out.get(id) ?? []), ...keys]);
  return out;
}

/** The leave years a date falls in: "C2027" (new rule, calendar year) or "F2026" (old rule, April to March). */
const periodOf = (d: Date): string => {
  const ym = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  return usesNewPolicy(ym) ? `C${ym.year}` : `F${fiscalYearOf(ym)}`;
};

/** Attaches `unpaidDays` (yyyy-MM-dd) to approved leaves. Used by the leave lists and the team calendar. */
export async function withUnpaidDays<T extends { id: string; userId: string; status: string; fromDate: Date | string; toDate: Date | string }>(leaves: T[]): Promise<(T & { unpaidDays: string[] })[]> {
  const cache = new Map<string, Map<string, string[]>>();
  const periods = (l: T) => [...new Set([periodOf(new Date(l.fromDate)), periodOf(new Date(l.toDate))])];
  for (const l of leaves) {
    if (l.status !== 'APPROVED') continue;
    for (const p of periods(l)) {
      const k = `${l.userId}|${p}`;
      if (cache.has(k)) continue;
      const n = Number(p.slice(1));
      cache.set(k, p.startsWith('C') ? await calendarUnpaidDaysByLeave(l.userId, n) : await legacyUnpaidDaysByLeave(l.userId, n));
    }
  }
  return leaves.map((l) => ({
    ...l,
    unpaidDays: l.status === 'APPROVED' ? [...new Set(periods(l).flatMap((p) => cache.get(`${l.userId}|${p}`)?.get(l.id) ?? []))].sort() : [],
  }));
}
