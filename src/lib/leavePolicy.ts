/**
 * The company's leave rule, in one place.
 *
 * From 1 January 2027 (calendar year, January to December):
 *  - Every employee gets Casual Leave 5 days, Sick Leave 5 days and Privilege Leave 8 days a year, credited on
 *    1 January. Someone who joins during the year gets the months left in that year, rounded to half days.
 *  - Each kind of leave draws only from its own balance. Days beyond it are unpaid (loss of pay).
 *  - Balances reset on 1 January: nothing is carried forward or cashed out.
 *
 * Up to 31 December 2026 the old rule (1.5 days of paid leave a month, April to March) still counts the leave of
 * those months, so December 2026 payroll and old leave lists come out as they did. It is not shown anywhere.
 *
 * Nothing here touches the database, so the same rule runs the same way for the leave screens, payroll and tests.
 */

// ── The rule from 1 January 2027 ─────────────────────────────────────────────

export const NEW_POLICY_YEAR = 2027;
export type PoolType = 'CASUAL' | 'SICK' | 'EARNED';
/** The three kinds of paid leave with a yearly balance. EARNED is shown as Privilege Leave. */
export const POOL_TYPES: readonly PoolType[] = ['CASUAL', 'SICK', 'EARNED'];
export const isPoolType = (t: string): t is PoolType => (POOL_TYPES as readonly string[]).includes(t);
export const ANNUAL_ALLOWANCE: Record<PoolType, number> = { CASUAL: 5, SICK: 5, EARNED: 8 };
export const POOL_LABELS: Record<PoolType, string> = { CASUAL: 'Casual Leave', SICK: 'Sick Leave', EARNED: 'Privilege Leave' };
export const POOL_SHORT: Record<PoolType, string> = { CASUAL: 'CL', SICK: 'SL', EARNED: 'PL' };

/** What a person can apply for. */
/** The first day Casual, Sick and Privilege Leave can be taken (yyyy-MM-dd). Before it only loss of pay can be applied for. */
export const NEW_POLICY_START = `${NEW_POLICY_YEAR}-01-01`;
export const BEFORE_START_MESSAGE = 'Casual, Sick and Privilege Leave can be taken only from 1 January 2027. For earlier dates apply for Loss of Pay.';

/** True when a request uses a paid balance for a day before 1 January 2027. */
export function opensTooEarly(type: string, fromDate: string): boolean {
  return isPoolType(type) && fromDate.slice(0, 10) < NEW_POLICY_START;
}

export const APPLY_TYPES = ['CASUAL', 'SICK', 'EARNED', 'LOP'] as const;

/** Leave on these months is counted by the new rule. */
export const usesNewPolicy = (ym: YearMonth) => ym.year >= NEW_POLICY_YEAR;

const roundHalf = (n: number) => Math.round(n * 2) / 2;

/** The year's allowance: the full 5 / 5 / 8, or the months left in the year for someone who joined during it. */
export function allowanceFor(year: number, joined?: Date | null): Record<PoolType, number> {
  let months = 12;
  if (joined) {
    const j = istMonth(joined);
    if (j.year > year) months = 0;
    else if (j.year === year) months = 13 - j.month;
  }
  return {
    CASUAL: roundHalf(ANNUAL_ALLOWANCE.CASUAL * months / 12),
    SICK:   roundHalf(ANNUAL_ALLOWANCE.SICK * months / 12),
    EARNED: roundHalf(ANNUAL_ALLOWANCE.EARNED * months / 12),
  };
}

export interface LeaveDay { key: string; type: PoolType; leaveId: string } // key = yyyy-MM-dd
export interface PoolResult { allowance: number; used: number; unpaid: number; available: number }
export interface CalendarMonth { taken: number; used: number; lop: number }
export interface CalendarYearResult {
  year:  number;
  pools: Record<PoolType, PoolResult>;
  /** By "YYYY-MM": paid-leave days taken, covered by a balance, and unpaid. */
  months: Record<string, CalendarMonth>;
  /** Day keys (yyyy-MM-dd) of each leave that a balance did not cover. */
  unpaidByLeave: Map<string, string[]>;
}

/** Goes through the year's leave days in date order; each one uses its own kind's balance, the rest is unpaid. */
export function simulateCalendarYear(opts: { year: number; allowance: Record<PoolType, number>; days: LeaveDay[]; upTo?: YearMonth }): CalendarYearResult {
  const pools = Object.fromEntries(POOL_TYPES.map((t) => [t, { allowance: opts.allowance[t], used: 0, unpaid: 0, available: opts.allowance[t] }])) as Record<PoolType, PoolResult>;
  const months: Record<string, CalendarMonth> = {};
  const unpaidByLeave = new Map<string, string[]>();
  const last = opts.upTo ? monthKey(opts.upTo) : `${opts.year}-12`;

  for (const d of [...opts.days].sort((a, b) => a.key.localeCompare(b.key))) {
    const mk = d.key.slice(0, 7);
    if (mk > last) break;
    const p = pools[d.type];
    const covered = Math.min(1, Math.max(0, p.available));
    p.used = round(p.used + covered);
    p.unpaid = round(p.unpaid + 1 - covered);
    p.available = round(p.available - covered);
    const m = months[mk] ?? (months[mk] = { taken: 0, used: 0, lop: 0 });
    m.taken += 1; m.used = round(m.used + covered); m.lop = round(m.lop + 1 - covered);
    if (covered < 1) unpaidByLeave.set(d.leaveId, [...(unpaidByLeave.get(d.leaveId) ?? []), d.key]);
  }
  return { year: opts.year, pools, months, unpaidByLeave };
}

/** Paid leave left in all three balances together at the end of a month ("YYYY-MM"). */
export function availableAfter(r: CalendarYearResult, mk: string): number {
  const total = POOL_TYPES.reduce((n, t) => n + r.pools[t].allowance, 0);
  const used = Object.entries(r.months).filter(([k]) => k <= mk).reduce((n, [, m]) => n + m.used, 0);
  return round(total - used);
}

export const LEAVE_RULE_SUMMARY =
  'Casual Leave 5, Sick Leave 5 and Privilege Leave 8 days a year (January to December), from 1 January 2027.';

/** The rule as a short table (Settings). */
export const LEAVE_RULE_LINES: [string, string][] = [
  ['Casual Leave (CL)', `${ANNUAL_ALLOWANCE.CASUAL} days a year`],
  ['Sick Leave (SL)', `${ANNUAL_ALLOWANCE.SICK} days a year`],
  ['Privilege Leave (PL)', `${ANNUAL_ALLOWANCE.EARNED} days a year`],
  ['Leave year', 'January to December. Balances reset on 1 January; nothing is carried forward or cashed out'],
  ['Who gets it', 'Every employee. Someone who joins during the year gets it for the months left in that year, rounded to half days'],
  ['Beyond the balance', 'Each kind of leave uses only its own balance. Days beyond it are unpaid (loss of pay)'],
  ['Starts', '1 January 2027'],
];

// ── The old rule, only for leave up to 31 December 2026 ──────────────────────

export const MONTHLY_ACCRUAL = 1.5;
/** A new full-time employee is on probation for this many months (no paid leave until it ends). */
export const PROBATION_MONTHS = 3;
/** First month of the accounting year (April). */
export const FY_START_MONTH = 4;
export interface YearMonth { year: number; month: number } // month 1-12

const IST_MS = 5.5 * 60 * 60 * 1000;
/** The India calendar month a moment falls in. */
export function istMonth(d: Date): YearMonth {
  const t = new Date(d.getTime() + IST_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1 };
}

export const monthKey = (ym: YearMonth) => `${ym.year}-${String(ym.month).padStart(2, '0')}`;
const index = (ym: YearMonth) => ym.year * 12 + (ym.month - 1);

/** The accounting year a month belongs to, named by the year it starts in (Oct 2026 and Feb 2027 are both 2026). */
export const fiscalYearOf = (ym: YearMonth) => (ym.month >= FY_START_MONTH ? ym.year : ym.year - 1);
export const fiscalYearLabel = (fy: number) => `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
export const fiscalYearMonths = (fy: number): YearMonth[] =>
  Array.from({ length: 12 }, (_, i) => {
    const m = FY_START_MONTH + i;
    return m <= 12 ? { year: fy, month: m } : { year: fy + 1, month: m - 12 };
  });
/** "April 2026 to March 2027" */
export const fiscalYearRangeText = (fy: number) => `April ${fy} to March ${fy + 1}`;

export interface MonthResult {
  year:       number;
  month:      number;
  credit:     number; // days earned this month
  taken:      number; // paid-leave days taken this month
  used:       number; // days taken that the balance covered
  lop:        number; // days taken beyond the balance (unpaid)
  balanceEnd: number;
}

export interface YearResult {
  fiscalYear:     number;
  carriedForward: number;
  accrued:        number;
  used:           number;
  lop:            number;
  /** Balance at the end of the last month counted. */
  balance:        number;
  months:         MonthResult[];
}

/**
 * Walks the year month by month: add 1.5, take leave out of the balance, anything beyond it is unpaid.
 *  - earnsFrom: the first month the employee earns leave in ('never' = interns; null = from the start of the year).
 *  - taken:   paid-leave days taken, by "YYYY-MM".
 *  - upTo:    the last month to count (usually this month).
 */
export function simulateYear(opts: {
  fiscalYear:     number;
  earnsFrom?:     YearMonth | 'never' | null;
  carriedForward?: number;
  taken?:         Record<string, number>;
  upTo:           YearMonth;
}): YearResult {
  const carriedForward = Math.max(0, opts.carriedForward ?? 0);
  let balance = carriedForward;
  let accrued = 0, used = 0, lop = 0;
  const months: MonthResult[] = [];

  for (const ym of fiscalYearMonths(opts.fiscalYear)) {
    if (index(ym) > index(opts.upTo)) break;
    const started = opts.earnsFrom === 'never' ? false : !opts.earnsFrom || index(ym) >= index(opts.earnsFrom);
    const taken   = opts.taken?.[monthKey(ym)] ?? 0;
    const credit  = started ? MONTHLY_ACCRUAL : 0;
    balance += credit;
    const covered = Math.min(taken, Math.max(0, balance));
    balance -= covered;
    accrued += credit; used += covered; lop += taken - covered;
    months.push({ ...ym, credit, taken, used: covered, lop: round(taken - covered), balanceEnd: round(balance) });
  }
  return { fiscalYear: opts.fiscalYear, carriedForward, accrued: round(accrued), used: round(used), lop: round(lop), balance: round(balance), months };
}

/** Half days are allowed, so everything is kept to 2 decimals. */
export function round(n: number): number { return Math.round(n * 100) / 100; }

// ── Who earns leave: interns, probation, confirmed ────────────────────────────

export type EmploymentStage = 'INTERN' | 'PROBATION' | 'CONFIRMED';

export const EMPLOYMENT_STAGES: { value: EmploymentStage; label: string; help: string }[] = [
  { value: 'INTERN',    label: 'Intern',       help: 'Converting to full-time starts a 3-month probation.' },
  { value: 'PROBATION', label: 'On probation', help: `First ${PROBATION_MONTHS} months as full-time.` },
  { value: 'CONFIRMED', label: 'Confirmed',    help: 'Past probation.' },
];

export interface EligibilityInput {
  stage?:           string | null;
  designation?:     string | null;
  joiningDate?:     Date | null;
  createdAt:        Date;
  probationEndsOn?: Date | null;
}

export interface LeaveEligibility {
  stage:           EmploymentStage;
  /** true when nobody has set the stage yet and it was worked out from the designation */
  assumed:         boolean;
  /** The first month 1.5 days are credited in (null = never, for interns). */
  earnsFrom:       YearMonth | null;
  probationEndsOn: Date | null;
  summary:         string;
}

/** The stage that applies: what an admin set, else "intern" if the designation says so, else confirmed. */
export function resolveStage(stage: string | null | undefined, designation: string | null | undefined): { stage: EmploymentStage; assumed: boolean } {
  if (stage === 'INTERN' || stage === 'PROBATION' || stage === 'CONFIRMED') return { stage, assumed: false };
  return { stage: /intern/i.test(designation ?? '') ? 'INTERN' : 'CONFIRMED', assumed: true };
}

const addMonthsUtc = (d: Date, n: number) => { const r = new Date(d); r.setUTCMonth(r.getUTCMonth() + n); return r; };
const MONTH_NAMES_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLabel = (ym: YearMonth) => `${MONTH_NAMES_LONG[ym.month - 1]} ${ym.year}`;
const dayLabel = (d: Date) => { const t = istMonth(d); return `${new Date(d.getTime() + IST_MS).getUTCDate()} ${MONTH_NAMES_LONG[t.month - 1]} ${t.year}`; };

/** When someone starts earning paid leave, and a plain-words explanation of why. */
export function leaveEligibility(i: EligibilityInput, now: Date = new Date()): LeaveEligibility {
  const { stage, assumed } = resolveStage(i.stage, i.designation);
  const joined = i.joiningDate ?? i.createdAt;

  if (stage === 'INTERN') {
    return { stage, assumed, earnsFrom: null, probationEndsOn: null,
      summary: 'Interns do not earn paid leave. Any leave taken is unpaid until they are converted to full-time and finish probation.' };
  }
  if (stage === 'PROBATION') {
    const ends = i.probationEndsOn ?? addMonthsUtc(joined, PROBATION_MONTHS);
    const earnsFrom = istMonth(ends);
    const over = ends.getTime() <= now.getTime();
    return { stage, assumed, earnsFrom, probationEndsOn: ends,
      summary: over
        ? `Probation ended on ${dayLabel(ends)}. Earns ${MONTHLY_ACCRUAL} days of paid leave a month from ${monthLabel(earnsFrom)}.`
        : `On probation until ${dayLabel(ends)}. Paid leave (${MONTHLY_ACCRUAL} days a month) starts from ${monthLabel(earnsFrom)}; any leave before then is unpaid.` };
  }
  const joinedMonth = istMonth(joined);
  const confirmedMonth = i.probationEndsOn ? istMonth(i.probationEndsOn) : null;
  const earnsFrom = confirmedMonth && index(confirmedMonth) > index(joinedMonth) ? confirmedMonth : joinedMonth;
  return { stage, assumed, earnsFrom, probationEndsOn: i.probationEndsOn ?? null,
    summary: `Earns ${MONTHLY_ACCRUAL} days of paid leave a month from ${monthLabel(earnsFrom)}.` };
}
