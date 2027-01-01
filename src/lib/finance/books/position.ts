/**
 * How much of the bank balance is free for day-to-day use. No database here.
 *
 * Part of what sits in the bank is not the company's to spend: GST collected on invoices, TDS taken off vendors,
 * PF and professional tax taken off salaries. That is set aside first. What is left is free cash; the page then
 * shows the payments already due out and the invoices expected in, so the squeeze (or the cushion) is plain.
 *
 * A figure is ACTUAL when a document carries it (salary register, typed-in return figure), and an ESTIMATE when it
 * is worked out here because the month is not closed yet. Estimates are always labelled.
 */
import type { DueComponent } from './dues';
import type { Upcoming } from './pending';

export interface Aside { name: string; amount: number; due: string | null; basis: 'ACTUAL' | 'ESTIMATE'; note: string; overdue: boolean }
export interface TaxRow { name: string; note: string; values: (number | null)[]; total: number; kind: 'OWED' | 'PAID' | 'CREDIT' }
export interface Position {
  balance: number; asOf: string | null;
  aside: Aside[]; asideTotal: number; free: number;
  out: { name: string; amount: number; due: string | null }[]; outTotal: number; afterOut: number;
  expectedIn: number; afterAll: number;
  taxMonths: string[]; taxes: TaxRow[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const nextMonth = (m: string, n = 1) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
/** GST inside an amount that includes it at 18%. */
export const gstIn = (inclusive: number) => round2((inclusive * 18) / 118);

export function position(input: {
  balance: number; asOf: string | null; today: string; months: string[];
  dues: DueComponent[];
  tally: { month: string; sales: number; purchases: number }[]; tallyThrough: string | null;
  upcoming: Upcoming[]; toReceive: number; heldByMonth: Record<string, number>;
  monthLabel: (m: string) => string;
}): Position {
  const { dues: list, today, monthLabel } = input;
  // the bank balance is as of its last statement day: what is owed is counted up to that month, not a month
  // that has only begun since (on 1 January, with the bank read to 23 December, January owes nothing yet)
  const asOfMonth = (input.asOf ?? today).slice(0, 7);
  const thisMonth = asOfMonth < today.slice(0, 7) ? asOfMonth : today.slice(0, 7);
  const comp = (k: string) => list.find((c) => c.key === k);
  const aside: Aside[] = [];

  // 1. what a document says is payable and the bank has not paid (or not in full)
  for (const u of input.upcoming) if (u.kind === 'TAX') aside.push({ name: u.name, amount: u.amount, due: u.due, basis: 'ACTUAL', note: u.note, overdue: u.overdue });

  // 2. months not closed yet: no register or return figure, and no payment seen. Worked out, and labelled so.
  const open = (key: string, month: string) => { const r = comp(key)?.rows.find((x) => x.month === month); return !r || (r.due == null && r.paid === 0); };
  const lastKnown = (key: string) => [...(comp(key)?.rows ?? [])].reverse().find((r) => r.due != null && r.due > 0);
  const months = input.months.filter((m) => m <= thisMonth);
  for (const [key, label, day] of [['PF', 'Provident fund', '15'], ['PT', 'Professional tax', '20']] as const) {
    const last = lastKnown(key);
    if (!last) continue;
    for (const m of months.filter((x) => x > last.month)) {
      if (!open(key, m)) continue;
      aside.push({ name: `${label} · ${monthLabel(m)}`, amount: last.due as number, due: `${nextMonth(m)}-${day}`, basis: 'ESTIMATE', note: `About the same as ${monthLabel(last.month)}; the real figure comes with that month's salary register`, overdue: false });
    }
  }
  for (const t of input.tally) {
    if (t.month > thisMonth || !open('GST', t.month) || t.sales <= 0) continue;
    const amount = Math.max(0, round2(gstIn(t.sales) - gstIn(t.purchases)));
    if (amount > 0) aside.push({ name: `GST · ${monthLabel(t.month)}`, amount, due: `${nextMonth(t.month)}-20`, basis: 'ESTIMATE', overdue: `${nextMonth(t.month)}-20` < today,
      note: `18% inside the invoices in Tally${input.tallyThrough && input.tallyThrough.slice(0, 7) === t.month ? ` up to ${input.tallyThrough.slice(8)} ${monthLabel(t.month).split(' ')[0]}` : ''}, less 18% inside the bills. Type the GSTR-3B figure under Payable & paid to replace it` });
  }
  const tdsRows = (comp('TDS_OTHER')?.rows ?? []).filter((r) => r.paid > 0).slice(-3);
  if (tdsRows.length && input.months.includes(thisMonth) && open('TDS_OTHER', thisMonth)) {
    const avg = round2(tdsRows.reduce((n, r) => n + r.paid, 0) / tdsRows.length);
    aside.push({ name: `TDS on vendors · ${monthLabel(thisMonth)}`, amount: avg, due: `${nextMonth(thisMonth)}-07`, basis: 'ESTIMATE', overdue: false, note: `The average of the last ${tdsRows.length} months paid; type the month's figure under Payable & paid to replace it` });
  }
  aside.sort((a, b) => ((a.due ?? '9') < (b.due ?? '9') ? -1 : 1));

  const asideTotal = round2(aside.reduce((n, a) => n + a.amount, 0));
  const free = round2(input.balance - asideTotal);
  const out = input.upcoming.filter((u) => u.kind !== 'TAX').map((u) => ({ name: u.estimate ? `${u.name} (about)` : u.name, amount: u.amount, due: u.due }));
  const outTotal = round2(out.reduce((n, o) => n + o.amount, 0));

  // the taxes side by side, month by month
  const of = (key: string, pick: 'paid' | 'due') => months.map((m) => { const r = comp(key)?.rows.find((x) => x.month === m); const v = r ? r[pick] : null; return v == null || v === 0 ? null : v; });
  const row = (kind: TaxRow['kind'], name: string, note: string, values: (number | null)[]): TaxRow => ({ kind, name, note, values, total: round2(values.reduce((n: number, v) => n + (v ?? 0), 0)) });
  const ALWAYS = ['GST payable, as per the return', 'TDS clients held back on our invoices'];
  const taxes = [
    row('OWED', 'GST inside our invoices', 'Worked out at 18% of the invoices in Tally', months.map((m) => { const t = input.tally.find((x) => x.month === m); return t && t.sales > 0 ? gstIn(t.sales) : null; })),
    row('OWED', 'GST payable, as per the return', 'Typed in under Payable & paid', of('GST', 'due')),
    row('PAID', 'GST paid', 'From the bank, the month after', of('GST', 'paid')),
    row('CREDIT', 'TDS clients held back on our invoices', 'Invoice in Tally less what the client paid into the bank; ours to claim against income tax', months.map((m) => input.heldByMonth[m] ?? null)),
    row('OWED', 'TDS we took off salaries', 'Salary register; deposited through Razorpay', of('TDS_SALARY', 'due')),
    row('PAID', 'TDS we paid on vendors, rent, professionals', 'From the bank, the month after', of('TDS_OTHER', 'paid')),
    row('PAID', 'PF paid', 'From the bank, the month after', of('PF', 'paid')),
    row('PAID', 'Professional tax paid', 'From the bank', of('PT', 'paid')),
  ].filter((r) => ALWAYS.includes(r.name) || r.values.some((v) => v != null));
  const used = months.filter((_, i) => taxes.some((r) => r.values[i] != null));

  return {
    balance: round2(input.balance), asOf: input.asOf, aside, asideTotal, free, out, outTotal,
    afterOut: round2(free - outTotal), expectedIn: round2(input.toReceive), afterAll: round2(free - outTotal + input.toReceive),
    taxMonths: used, taxes: taxes.map((r) => ({ ...r, values: r.values.filter((_, i) => used.includes(months[i])) })),
  };
}
