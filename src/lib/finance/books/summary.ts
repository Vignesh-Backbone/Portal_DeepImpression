/**
 * The Finance overview, worked out from what was uploaded: bank lines, salary registers and Tally vouchers.
 * Nothing here is typed in by hand and nothing is a plan. No database here.
 */
import { STATUTORY, TRANSFER } from './categories';
import type { MonthTotals } from './payroll';

export interface Line { account: string; date: string; seq: number; withdrawal: number; deposit: number; balance: number | null; category: string; party: string }
const round2 = (n: number) => Math.round(n * 100) / 100;
const monthOf = (d: string) => d.slice(0, 7);

export interface AccountRow { account: string; from: string; to: string; opening: number | null; closing: number | null; lines: number }

/** Each account's period, and its balance before the first line and after the last one. */
export function accounts(lines: Line[]): AccountRow[] {
  const by = new Map<string, Line[]>();
  for (const l of lines) { if (!by.has(l.account)) by.set(l.account, []); by.get(l.account)!.push(l); }
  return [...by.entries()].map(([account, ls]) => {
    ls.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
    const first = ls[0], last = ls[ls.length - 1];
    return {
      account, from: first.date, to: last.date, lines: ls.length,
      opening: first.balance == null ? null : round2(first.balance + first.withdrawal - first.deposit),
      closing: last.balance,
    };
  }).sort((a, b) => a.account.localeCompare(b.account));
}

export interface MonthRow { month: string; in: number; out: number; net: number; closing: number | null; has: boolean }

/** Money in and out per month (own-account transfers left out), and the balance across all accounts at each month end. */
export function monthly(lines: Line[], months: string[]): MonthRow[] {
  const sorted = [...lines].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  const names = [...new Set(sorted.map((l) => l.account))];
  return months.map((month) => {
    const mine = sorted.filter((l) => monthOf(l.date) === month && l.category !== TRANSFER);
    const inn = round2(mine.reduce((n, l) => n + l.deposit, 0)), out = round2(mine.reduce((n, l) => n + l.withdrawal, 0));
    // balance at month end: every account's last known balance on or before the last day of the month
    let closing: number | null = null;
    for (const a of names) {
      const upto = sorted.filter((l) => l.account === a && monthOf(l.date) <= month && l.balance != null);
      if (upto.length) closing = (closing ?? 0) + (upto[upto.length - 1].balance as number);
    }
    return { month, in: inn, out, net: round2(inn - out), closing: closing == null ? null : round2(closing), has: mine.length > 0 };
  });
}

export interface Slice { name: string; amount: number; count: number }
const slices = (m: Map<string, [number, number]>): Slice[] =>
  [...m.entries()].map(([name, [amount, count]]) => ({ name, amount: round2(amount), count })).sort((a, b) => b.amount - a.amount);

/** Totals by category and by party, for money in and money out. Own-account transfers are left out. */
export function breakdown(lines: Line[]) {
  const catIn = new Map<string, [number, number]>(), catOut = new Map<string, [number, number]>();
  const partyIn = new Map<string, [number, number]>(), partyOut = new Map<string, [number, number]>();
  const add = (m: Map<string, [number, number]>, k: string, v: number) => { const c = m.get(k) ?? [0, 0]; m.set(k, [c[0] + v, c[1] + 1]); };
  for (const l of lines) {
    if (l.category === TRANSFER) continue;
    if (l.deposit > 0) { add(catIn, l.category, l.deposit); add(partyIn, l.party, l.deposit); }
    if (l.withdrawal > 0) { add(catOut, l.category, l.withdrawal); add(partyOut, l.party, l.withdrawal); }
  }
  const out = slices(catOut);
  return {
    in: slices(catIn), out, partiesIn: slices(partyIn), partiesOut: slices(partyOut),
    statutory: round2(out.filter((s) => STATUTORY.includes(s.name)).reduce((n, s) => n + s.amount, 0)),
  };
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const lastDay = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

export interface SalaryCheck extends MonthTotals { from: string; to: string; paid: number; payments: number; expected: number; gap: number }

/**
 * Each salary month beside the bank. A month's salaries leave the bank from its last few days to the 20th of the next
 * month, as transfers to the payroll provider. The provider pays the net salaries and deposits the TDS and
 * professional tax, so what it should have been sent is net pay + TDS + professional tax.
 */
export function salaryChecks(totals: MonthTotals[], lines: Line[]): SalaryCheck[] {
  return totals.map((t) => {
    const end = lastDay(t.month);
    const from = addDays(end, -3), to = addDays(end, 20);
    const sent = lines.filter((l) => l.category === 'Salaries' && l.withdrawal > 0 && l.date >= from && l.date <= to);
    const paid = round2(sent.reduce((n, l) => n + l.withdrawal, 0));
    const expected = round2(t.net + t.tds + t.pt);
    return { ...t, from, to, paid, payments: sent.length, expected, gap: round2(paid - expected) };
  });
}

export interface VoucherLike { date: string; kind: string; party: string; amount: number }

/** Tally by month and by party: sales less credit notes, purchases less debit notes, receipts and payments. */
export function tallySummary(vouchers: VoucherLike[], months: string[]) {
  const row = () => ({ sales: 0, purchases: 0, receipts: 0, payments: 0, journals: 0 });
  const by = new Map(months.map((m) => [m, row()]));
  const customers = new Map<string, [number, number]>(), vendors = new Map<string, [number, number]>();
  const bump = (m: Map<string, [number, number]>, k: string, v: number) => { const c = m.get(k) ?? [0, 0]; m.set(k, [c[0] + v, c[1] + 1]); };
  let count = 0;
  for (const v of vouchers) {
    const r = by.get(monthOf(v.date));
    if (!r) continue;
    count++;
    if (v.kind === 'SALES') { r.sales += v.amount; bump(customers, v.party, v.amount); }
    else if (v.kind === 'CREDIT_NOTE') { r.sales -= v.amount; bump(customers, v.party, -v.amount); }
    else if (v.kind === 'PURCHASE') { r.purchases += v.amount; bump(vendors, v.party, v.amount); }
    else if (v.kind === 'DEBIT_NOTE') { r.purchases -= v.amount; bump(vendors, v.party, -v.amount); }
    else if (v.kind === 'RECEIPT') r.receipts += v.amount;
    else if (v.kind === 'PAYMENT') r.payments += v.amount;
    else if (v.kind === 'JOURNAL') r.journals += v.amount;
  }
  return {
    count,
    months: months.map((m) => { const r = by.get(m)!; return { month: m, sales: round2(r.sales), purchases: round2(r.purchases), receipts: round2(r.receipts), payments: round2(r.payments), journals: round2(r.journals) }; }),
    customers: slices(customers).slice(0, 25), vendors: slices(vendors).slice(0, 25),
  };
}
