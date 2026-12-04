/**
 * The company's leave rule, in one place.
 *
 *  - Every employee earns 1.5 days of paid leave per month, credited on the 1st (from the month they join).
 *  - Leave is counted per accounting year, 1 April to 31 March.
 *  - At the end of the year the unused balance is either carried forward to the next year or cashed out
 *    (all of it, none of it, or part of it).
 *  - Leave taken beyond the balance is unpaid (loss of pay).
 *  - Interns earn no paid leave. After converting to full-time there is a 3-month probation, also without paid
 *    leave; the 1.5 days a month start from the month probation ends.
 *
 * Nothing here touches the database, so the same rule runs the same way for the leave screens, payroll and tests.
 */

export const MONTHLY_ACCRUAL = 1.5;
/** A new full-time employee is on probation for this many months (no paid leave until it ends). */
export const PROBATION_MONTHS = 3;
/** First month of the accounting year (April). */
export const FY_START_MONTH = 4;
/** A day's pay for leave cash-out: monthly basic ÷ 26 working days (Monday to Saturday), the portal's working month. */
export const CASH_OUT_DIVISOR = 26;

/** Leave types that draw from the balance. SICK and CASUAL only exist on old records; they count as paid leave. */
export const POOL_TYPES = ['EARNED', 'SICK', 'CASUAL'] as const;
export const isPoolType = (t: string) => (POOL_TYPES as readonly string[]).includes(t);

/** The two things a person can apply for now. */
export const APPLY_TYPES = ['EARNED', 'LOP'] as const;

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

/** Splits a closing balance into days cashed out and days carried into the next year. */
export function settleBalance(closing: number, cashOutDays: number): { cashOut: number; carryForward: number } {
  const cashOut = Math.min(Math.max(0, round(cashOutDays)), Math.max(0, round(closing)));
  return { cashOut, carryForward: round(Math.max(0, closing) - cashOut) };
}

export const cashOutPerDay = (monthlyBasic: number) => round(monthlyBasic / CASH_OUT_DIVISOR);
export const cashOutAmount = (days: number, monthlyBasic: number) => round(days * (monthlyBasic / CASH_OUT_DIVISOR));

/** Half days are allowed, so everything is kept to 2 decimals. */
export function round(n: number): number { return Math.round(n * 100) / 100; }

/** The settlement can be run once the year is in its last month (March) or over. */
export function canSettle(fiscalYear: number, now: YearMonth): boolean {
  return index(now) >= index({ year: fiscalYear + 1, month: 3 });
}

export const LEAVE_RULE_SUMMARY =
  `${MONTHLY_ACCRUAL} days of paid leave per month, counted per accounting year (April to March). ` +
  'The balance can be carried forward or cashed out at the end of the year.';

/** The rule as a short table (Settings). */
export const LEAVE_RULE_LINES: [string, string][] = [
  ['Paid leave', `${MONTHLY_ACCRUAL} days per month (${MONTHLY_ACCRUAL * 12} days a year), credited on the 1st, for confirmed employees`],
  ['Interns', 'No paid leave. Leave taken is unpaid until they are converted to full-time and finish probation'],
  ['Probation', `${PROBATION_MONTHS} months for every new full-time employee. No paid leave during probation; the ${MONTHLY_ACCRUAL} days a month start from the month it ends`],
  ['Accounting year', 'April to March'],
  ['At year end', 'The unused balance is carried forward to the next year or cashed out'],
  ['Cash-out rate', `One day = monthly basic salary ÷ ${CASH_OUT_DIVISOR}`],
  ['Beyond the balance', 'Leave taken after the balance is used up is unpaid (loss of pay)'],
];

// ── Who earns leave: interns, probation, confirmed ────────────────────────────

export type EmploymentStage = 'INTERN' | 'PROBATION' | 'CONFIRMED';

export const EMPLOYMENT_STAGES: { value: EmploymentStage; label: string; help: string }[] = [
  { value: 'INTERN',    label: 'Intern',       help: 'No paid leave. Converting to full-time starts a 3-month probation.' },
  { value: 'PROBATION', label: 'On probation', help: `First ${PROBATION_MONTHS} months as full-time. No paid leave until probation ends.` },
  { value: 'CONFIRMED', label: 'Confirmed',    help: `Earns ${MONTHLY_ACCRUAL} days of paid leave a month.` },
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
