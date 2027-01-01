/**
 * Money still to come in and still to go out. No database here.
 *
 *  - To receive: every invoice raised (Tally sales vouchers; invoices seen in mail for dates Tally does not cover yet),
 *    less what the bank shows that client paid. An invoice is matched to one bank receipt, and a receipt to one invoice.
 *  - To pay: vendor bills the same way against payments, the taxes and PF not yet paid, the regular payments coming up,
 *    and the next salary run (an estimate from the last register).
 * Invoices raised before the first Tally Day Book are not known here, so money owed from before it does not show.
 */
import type { DueComponent } from './dues';

export interface Bill { party: string; date: string; amount: number; no: string | null; source: 'TALLY' | 'MAIL' }
export interface Money { date: string; amount: number; party: string; narration: string }
export type BillState = 'OPEN' | 'PART' | 'PAID';
export interface BillRow extends Bill { settled: number; settledOn: string | null; left: number; state: BillState; days: number; exact: boolean; heldBack: number }
export interface PartyRow { party: string; bills: BillRow[]; billed: number; settled: number; left: number; oldest: number }
export interface Side { parties: PartyRow[]; total: number; billed: number; count: number; ageing: [number, number, number, number]; from: string | null; heldBack: number; heldByMonth: Record<string, number> }
export interface Upcoming { kind: 'TAX' | 'REGULAR' | 'SALARY'; name: string; amount: number; due: string | null; note: string; overdue: boolean; estimate: boolean; key?: string }

const round2 = (n: number) => Math.round(n * 100) / 100;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const STOP = new Set(['pvt', 'private', 'priv', 'ltd', 'limited', 'llp', 'opc', 'm', 's', 'ms', 'the', 'and', 'co', 'company', 'p', 'l', 'lim', 'limi', 'limit', 'pv', 'pri', 'priva', 'privat']);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !STOP.has(w));

/** Whether two names are the same party: the bank cuts names short and drops "Private Limited", Tally spells them in full. */
export function sameParty(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (!x.length || !y.length || x[0] !== y[0]) return false;
  if (x.length === 1 || y.length === 1) return x[0].length >= 4;
  return x[1] === y[1] || (Math.min(x[1].length, y[1].length) >= 3 && (x[1].startsWith(y[1]) || y[1].startsWith(x[1])));
}

/** What a payment of this bill can come to: all of it, or less TDS at 1%, 2% or 10% of the value before 18% GST (or of the whole, with no GST). */
function amounts(total: number): number[] {
  const base = total / 1.18;
  return [total, ...[0.01, 0.02, 0.1].flatMap((r) => [total - base * r, total * (1 - r)])];
}

/** Matches bills to the money that settled them. Exact amounts first (one payment, one bill), then what is left, oldest bill first. */
export function settle(bills: Bill[], money: Money[], today: string): Side {
  const rows: BillRow[] = [...bills].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((b) => ({ ...b, settled: 0, settledOn: null, left: round2(b.amount), state: 'OPEN' as BillState, days: Math.max(0, days(b.date, today)), exact: false, heldBack: 0 }));
  const pays = [...money].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((m) => ({ ...m, left: m.amount }));

  for (const r of rows) {
    if (r.amount <= 0) continue;
    const want = amounts(r.amount);
    const hit = pays.find((p) => p.left === p.amount && p.date >= r.date && sameParty(p.party, r.party) && want.some((w) => Math.abs(w - p.amount) <= 2));
    if (hit) { hit.left = 0; r.settled = round2(hit.amount); r.left = 0; r.settledOn = hit.date; r.state = 'PAID'; r.exact = true; r.heldBack = round2(Math.max(0, r.amount - hit.amount)); }
  }
  for (const r of rows) {
    if (r.state === 'PAID' || r.amount <= 0) continue;
    for (const p of pays) {
      if (p.left <= 0 || p.date < r.date || !sameParty(p.party, r.party)) continue;
      const take = Math.min(p.left, r.left);
      p.left = round2(p.left - take); r.left = round2(r.left - take); r.settled = round2(r.settled + take); r.settledOn = p.date;
      if (r.left <= 0) break;
    }
    // within 10% and ₹-level short is the TDS the payer held back
    if (r.settled > 0 && r.left <= r.amount * 0.1 + 2) { r.heldBack = r.left; r.left = 0; r.state = 'PAID'; } else if (r.settled > 0) r.state = 'PART';
  }

  // credit and debit notes (negative bills) reduce what that party owes, oldest open bill first
  for (const note of rows.filter((r) => r.amount < 0)) {
    let credit = -note.amount;
    for (const r of rows) {
      if (credit <= 0) break;
      if (r.amount <= 0 || r.left <= 0 || !sameParty(r.party, note.party)) continue;
      const take = Math.min(credit, r.left);
      r.left = round2(r.left - take); credit = round2(credit - take);
      if (r.left <= 0) r.state = 'PAID'; else r.state = 'PART';
    }
    note.left = 0; note.state = 'PAID';
  }

  const parties: PartyRow[] = [];
  for (const r of rows) {
    if (r.amount <= 0) continue;
    let p = parties.find((x) => sameParty(x.party, r.party));
    if (!p) { p = { party: r.party, bills: [], billed: 0, settled: 0, left: 0, oldest: 0 }; parties.push(p); }
    p.bills.push(r); p.billed = round2(p.billed + r.amount); p.left = round2(p.left + r.left); p.settled = round2(p.settled + r.settled);
    if (r.left > 0) p.oldest = Math.max(p.oldest, r.days);
  }
  parties.sort((a, b) => b.left - a.left || b.billed - a.billed);
  const open = rows.filter((r) => r.left > 0);
  const bucket = (lo: number, hi: number) => round2(open.filter((r) => r.days >= lo && r.days <= hi).reduce((n, r) => n + r.left, 0));
  const heldByMonth: Record<string, number> = {};
  for (const r of rows) if (r.heldBack > 0) heldByMonth[r.date.slice(0, 7)] = round2((heldByMonth[r.date.slice(0, 7)] ?? 0) + r.heldBack);
  return {
    heldBack: round2(rows.reduce((n, r) => n + r.heldBack, 0)), heldByMonth,
    parties, total: round2(open.reduce((n, r) => n + r.left, 0)), billed: round2(rows.filter((r) => r.amount > 0).reduce((n, r) => n + r.amount, 0)), count: open.length,
    ageing: [bucket(0, 30), bucket(31, 60), bucket(61, 90), bucket(91, 1e9)], from: rows[0]?.date ?? null,
  };
}

const nextMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); };
const DUE_DAY: Record<string, string> = { PF: '15', PT: '20', GST: '20', TDS_OTHER: '07' };

/** Taxes and PF with a payable and no (or a short) payment, regular payments due in the next 45 days, and the next salary run. */
export function upcoming(dueList: DueComponent[], regular: { name: string; amount: number; nextRenewal: string; kind: string | null }[], salary: { month: string; expected: number; paid: number } | null, today: string, monthLabel: (m: string) => string, bankFrom: string | null = null): Upcoming[] {
  const out: Upcoming[] = [];
  for (const c of dueList) {
    if (!c.bank) continue;
    for (const r of c.rows) {
      if (r.due == null || !['NOT_DUE', 'NOT_SEEN', 'SHORT'].includes(r.status)) continue;
      // a month's tax is paid the month after: with no bank statement for that month, "no payment seen" proves nothing
      if (bankFrom && nextMonth(r.month) < bankFrom.slice(0, 7)) continue;
      const due = `${nextMonth(r.month)}-${DUE_DAY[c.key] ?? '20'}`;
      out.push({ kind: 'TAX', name: `${c.name} · ${monthLabel(r.month)}`, amount: round2(r.due - r.paid), due, overdue: due < today, estimate: false, key: r.key,
        note: r.status === 'SHORT' ? `Payable ₹${r.due.toLocaleString('en-IN')}, paid ₹${r.paid.toLocaleString('en-IN')}` : r.status === 'NOT_SEEN' ? 'No payment seen in the bank' : 'Not due yet' });
    }
  }
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) + 45 * 86_400_000).toISOString().slice(0, 10);
  for (const s of regular) {
    if (s.nextRenewal > limit) continue;
    out.push({ kind: 'REGULAR', name: s.name, amount: round2(s.amount), due: s.nextRenewal, overdue: s.nextRenewal < today, estimate: false, note: (s.kind ?? 'Subscription').toLowerCase().replace(/^./, (c) => c.toUpperCase()) });
  }
  // salaries already listed under Regular payments are that same money: never show the run twice
  if (salary && !out.some((u) => u.kind === 'REGULAR' && /salar|payroll/i.test(u.name))) {
    const next = nextMonth(salary.month);
    out.push({ kind: 'SALARY', name: `Salaries · ${monthLabel(next)}`, amount: round2(salary.expected), due: `${nextMonth(next)}-01`, overdue: false, estimate: true, note: `About the same as ${monthLabel(salary.month)} (net pay + TDS + PT). The real figure comes with that month's register.` });
  }
  return out.sort((a, b) => ((a.due ?? '9') < (b.due ?? '9') ? -1 : 1));
}
