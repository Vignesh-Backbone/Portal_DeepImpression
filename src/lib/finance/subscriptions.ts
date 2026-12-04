/**
 * Subscription planner maths. No database here, so it is easy to test.
 * Dates are plain "yyyy-MM-dd" strings (calendar days, no timezone problems); money is rupees.
 */
export type Cycle = 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY';
export const CYCLE_MONTHS: Record<Cycle, number> = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };
export const CYCLE_LABEL: Record<Cycle, string> = { MONTHLY: 'Monthly', QUARTERLY: 'Every 3 months', HALF_YEARLY: 'Every 6 months', YEARLY: 'Yearly' };

export interface SubLike {
  id: string; name: string; amount: number; cycle: Cycle; nextRenewal: string;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'ENDED'; remindDaysBefore: number; remindedFor?: string | null;
}

const at = (key: string) => new Date(`${key}T12:00:00Z`);
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
export const round2 = (n: number) => Math.round(n * 100) / 100;

export const daysBetween = (fromKey: string, toKey: string) => Math.round((at(toKey).getTime() - at(fromKey).getTime()) / 86400e3);

/** Adds whole months. The day is kept (the anchor), or the last day of a shorter month: 31 Jan + 1 month = 28 Feb, then 31 Mar. */
export function addMonths(key: string, months: number, anchorDay?: number): string {
  const d = at(key);
  const day = anchorDay ?? d.getUTCDate();
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(total / 12), m = total % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return keyOf(new Date(Date.UTC(y, m, Math.min(day, last), 12)));
}

export const nextRenewalAfter = (key: string, cycle: Cycle, anchorDay?: number) => addMonths(key, CYCLE_MONTHS[cycle], anchorDay);

/** What it costs per month, whatever the billing cycle. */
export const monthlyEquivalent = (amount: number, cycle: Cycle) => round2(amount / CYCLE_MONTHS[cycle]);

export function totals(subs: Pick<SubLike, 'amount' | 'cycle' | 'status'>[]) {
  const active = subs.filter((s) => s.status === 'ACTIVE');
  const monthly = round2(active.reduce((n, s) => n + monthlyEquivalent(s.amount, s.cycle), 0));
  return { activeCount: active.length, monthly, yearly: round2(monthly * 12) };
}

export interface Renewal { subscriptionId: string; name: string; date: string; amount: number }

/** Every payment that falls due from `from` to `to` (inclusive) for active subscriptions. */
export function renewalsBetween(subs: SubLike[], from: string, to: string): Renewal[] {
  const out: Renewal[] = [];
  for (const s of subs) {
    if (s.status !== 'ACTIVE') continue;
    const anchor = at(s.nextRenewal).getUTCDate();
    let date = s.nextRenewal;
    for (let guard = 0; guard < 400 && date <= to; guard++) {
      if (date >= from) out.push({ subscriptionId: s.id, name: s.name, date, amount: s.amount });
      date = nextRenewalAfter(date, s.cycle, anchor);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** The next `months` calendar months starting with the month of `today`, with what falls due in each. */
export function forecast(subs: SubLike[], today: string, months = 12): { month: string; total: number; renewals: Renewal[] }[] {
  const startMonth = `${today.slice(0, 7)}-01`;
  const endKey = addMonths(startMonth, months, 1);
  const all = renewalsBetween(subs, startMonth, addMonths(endKey, 0, 1));
  return Array.from({ length: months }, (_, i) => {
    const month = addMonths(startMonth, i, 1).slice(0, 7);
    const renewals = all.filter((r) => r.date.startsWith(month));
    return { month, total: round2(renewals.reduce((n, r) => n + r.amount, 0)), renewals };
  });
}

/** Days until the renewal (negative = it was due earlier and has not been marked paid). */
export const daysUntil = (today: string, renewal: string) => daysBetween(today, renewal);

/** Should a reminder go out today? Once per renewal date, from `remindDaysBefore` days ahead (also if it is overdue). */
export function needsReminder(s: SubLike, today: string): boolean {
  if (s.status !== 'ACTIVE') return false;
  if (s.remindedFor === s.nextRenewal) return false;
  return daysUntil(today, s.nextRenewal) <= s.remindDaysBefore;
}

/** What kind of regular payment it is. A blank kind means an ordinary subscription. */
export type RecurKind = 'SUBSCRIPTION' | 'AUTOPAY' | 'EMI' | 'RENT' | 'INSURANCE' | 'OTHER';
export const KIND_LABEL: Record<RecurKind, string> = { SUBSCRIPTION: 'Subscription', AUTOPAY: 'Auto-pay', EMI: 'EMI / loan', RENT: 'Rent', INSURANCE: 'Insurance', OTHER: 'Other' };
export const kindOf = (k: string | null | undefined): RecurKind => (k && k in KIND_LABEL ? (k as RecurKind) : 'SUBSCRIPTION');

/** An EMI: instalments left, and the money still to pay. Other kinds have no end. */
export function emiProgress(s: { kind?: string | null; amount: number; emiTotal?: number | null; emiPaid?: number | null }) {
  if (kindOf(s.kind) !== 'EMI' || !s.emiTotal) return null;
  const paid = Math.min(s.emiPaid ?? 0, s.emiTotal);
  const left = s.emiTotal - paid;
  return { total: s.emiTotal, paid, left, outstanding: round2(left * s.amount), done: left === 0 };
}

export const EXPENSE_CATEGORIES = [
  'Salaries & stipends', 'Software & subscriptions', 'Loan & EMI', 'Rent', 'Ads spend', 'Freelancers',
  'Internet & phone', 'Vehicle & fuel', 'Insurance', 'Travel', 'Food & meetings', 'Equipment', 'Taxes & fees', 'Other',
] as const;
export const INCOME_CATEGORIES = ['Client payment', 'Other income'] as const;
