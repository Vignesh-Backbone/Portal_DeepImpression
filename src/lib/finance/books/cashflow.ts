/**
 * The cash flow statement, from the bank statements alone: what the month opened with, what came in and went out
 * by kind, and what it closed with. Opening + movement always equals the bank's own closing balance. No database here.
 */
import { STATUTORY, TRANSFER } from './categories';

export interface CashLine { account: string; date: string; seq: number; withdrawal: number; deposit: number; balance: number | null; category: string }
export interface CashRow { name: string; values: number[]; total: number }
export interface CashSection { key: 'IN' | 'PEOPLE' | 'TAXES' | 'RUNNING' | 'FUNDING'; name: string; rows: CashRow[]; values: number[]; total: number }
export interface Cashflow { months: string[]; opening: (number | null)[]; closing: (number | null)[]; sections: CashSection[]; operations: number[]; net: number[]; operationsTotal: number; netTotal: number; unexplained: number[] }

const round2 = (n: number) => Math.round(n * 100) / 100;
const RECEIPTS = ['Client receipts', 'Tax refund', 'Refunds & reversals', 'Other receipts'];
const FUNDING = ['Loans & owner funds'];
const sectionOf = (category: string): CashSection['key'] =>
  RECEIPTS.includes(category) ? 'IN' : category === 'Salaries' ? 'PEOPLE' : STATUTORY.includes(category) ? 'TAXES' : FUNDING.includes(category) ? 'FUNDING' : 'RUNNING';
const NAMES: Record<CashSection['key'], string> = { IN: 'Money in from the business', PEOPLE: 'Salaries', TAXES: 'Taxes and PF', RUNNING: 'Running costs', FUNDING: 'Loans and owner funds' };

/**
 * @param lines  every bank line (all accounts, all dates: a month's opening balance needs the lines before it)
 * @param months the months to show, yyyy-MM, in order; months with no lines are left out
 */
export function cashflow(lines: CashLine[], months: string[]): Cashflow {
  const sorted = [...lines].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  const shown = months.filter((m) => sorted.some((l) => l.date.slice(0, 7) === m));
  const names = [...new Set(sorted.map((l) => l.account))];

  // balance across accounts just before a month starts, and at its end
  const balanceAt = (month: string, end: boolean): number | null => {
    let sum: number | null = null;
    for (const a of names) {
      const mine = sorted.filter((l) => l.account === a && l.balance != null);
      const upto = mine.filter((l) => (end ? l.date.slice(0, 7) <= month : l.date.slice(0, 7) < month));
      if (upto.length) sum = (sum ?? 0) + (upto[upto.length - 1].balance as number);
      else if (!end) { const first = mine.find((l) => l.date.slice(0, 7) === month); if (first) sum = (sum ?? 0) + (first.balance as number) + first.withdrawal - first.deposit; }
    }
    return sum == null ? null : round2(sum);
  };

  const by = new Map<string, number[]>(); // category → net per month (in is +, out is −)
  shown.forEach((m, i) => {
    for (const l of sorted) {
      if (l.date.slice(0, 7) !== m || l.category === TRANSFER) continue;
      if (!by.has(l.category)) by.set(l.category, shown.map(() => 0));
      by.get(l.category)![i] += l.deposit - l.withdrawal;
    }
  });
  const sum = (rows: { values: number[] }[]) => shown.map((_, i) => round2(rows.reduce((n, r) => n + r.values[i], 0)));
  const sections: CashSection[] = (['IN', 'PEOPLE', 'TAXES', 'RUNNING', 'FUNDING'] as const).map((key) => {
    const rows: CashRow[] = [...by.entries()].filter(([c]) => sectionOf(c) === key)
      .map(([name, v]) => ({ name, values: v.map(round2), total: round2(v.reduce((n, x) => n + x, 0)) }))
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const values = sum(rows);
    return { key, name: NAMES[key], rows, values, total: round2(values.reduce((n, x) => n + x, 0)) };
  }).filter((s) => s.rows.length > 0);

  const operations = sum(sections.filter((s) => s.key !== 'FUNDING'));
  const net = sum(sections);
  const opening = shown.map((m) => balanceAt(m, false)), closing = shown.map((m) => balanceAt(m, true));
  return {
    months: shown, opening, closing, sections, operations, net,
    operationsTotal: round2(operations.reduce((n, x) => n + x, 0)), netTotal: round2(net.reduce((n, x) => n + x, 0)),
    // what the bank's balances moved by that the lines do not explain (0 when the statements are complete)
    unexplained: shown.map((_, i) => (opening[i] == null || closing[i] == null ? 0 : round2((closing[i] as number) - (opening[i] as number) - net[i]))),
  };
}
