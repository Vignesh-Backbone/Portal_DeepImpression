/**
 * The P&L by month, by quarter or for the whole financial year. Rolls the monthly numbers up into periods so every view
 * (cashflow, plan vs actual, income, expenses) can show quarters or the year with the same tables.
 *
 * A period's plan is the plan of all its months. Its actual is the sum of the months that have actuals; a period whose
 * months are not all in yet is "partial" (coverage says how many), so it is not judged against its full plan.
 */
import type { Taxes } from './compute';

export type Period = 'month' | 'quarter' | 'fy';
export const PERIODS: [Period, string][] = [['month', 'Month'], ['quarter', 'Quarter'], ['fy', 'FY']];

interface MonthRow { month: string; incomePlan: number; incomeActual: number | null; expensePlan: number; expenseActual: number | null; taxPlan: Taxes; taxActual: Taxes | null; receipts: number | null; payments: number | null; bankIn: number | null; bankOut: number | null }
interface LineRow { plan: Record<string, number>; actual: Record<string, number> }
interface Rollable<M extends MonthRow, L extends LineRow> { fy: number; months: string[]; monthly: M[]; lines: L[]; actualSource: string[] }

const QUARTER = ['Apr–Jun', 'Jul–Sep', 'Oct–Dec', 'Jan–Mar'];
const yy = (n: number) => String(n % 100).padStart(2, '0');

/** Which period a month of the year falls in (the year's months start in April). */
export function periodKey(fy: number, index: number, period: Period): string {
  return period === 'month' ? '' : period === 'fy' ? `${fy}-FY` : `${fy}-Q${Math.floor(index / 3) + 1}`;
}

/** "Q3 · Oct–Dec", "FY 26-27", or null for an ordinary month. */
export function periodLabel(key: string): string | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(key);
  if (q) return `Q${q[2]} · ${QUARTER[Number(q[2]) - 1]}`;
  const f = /^(\d{4})-FY$/.exec(key);
  if (f) return `FY ${yy(Number(f[1]))}-${yy(Number(f[1]) + 1)}`;
  return null;
}

const sumOrNull = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((n, x) => n + (x ?? 0), 0) : null);
const addTaxes = (ts: Taxes[]): Taxes => ({
  gstCharged: ts.reduce((n, t) => n + t.gstCharged, 0), tdsByClients: ts.reduce((n, t) => n + t.tdsByClients, 0),
  gstOnBills: ts.reduce((n, t) => n + t.gstOnBills, 0), tdsOnVendors: ts.reduce((n, t) => n + t.tdsOnVendors, 0),
});

export function rollup<M extends MonthRow, L extends LineRow, D extends Rollable<M, L>>(data: D, period: Period): D & { coverage: Record<string, [number, number]> } {
  if (period === 'month') return { ...data, coverage: {} };
  const keys: string[] = [];
  const of = new Map<string, number[]>();
  data.months.forEach((m, i) => {
    const k = periodKey(data.fy, i, period);
    if (!of.has(k)) { of.set(k, []); keys.push(k); }
    of.get(k)!.push(i);
  });
  const coverage: Record<string, [number, number]> = {};
  const monthly = keys.map((k) => {
    const rows = of.get(k)!.map((i) => data.monthly[i]);
    const done = rows.filter((r) => r.incomeActual != null);
    coverage[k] = [done.length, rows.length];
    const taxDone = done.filter((r) => r.taxActual).map((r) => r.taxActual as Taxes);
    return {
      ...rows[0], month: k,
      incomePlan: rows.reduce((n, r) => n + r.incomePlan, 0), expensePlan: rows.reduce((n, r) => n + r.expensePlan, 0),
      incomeActual: sumOrNull(rows.map((r) => r.incomeActual)), expenseActual: sumOrNull(rows.map((r) => r.expenseActual)),
      taxPlan: addTaxes(rows.map((r) => r.taxPlan)), taxActual: taxDone.length ? addTaxes(taxDone) : null,
      receipts: sumOrNull(rows.map((r) => r.receipts)), payments: sumOrNull(rows.map((r) => r.payments)),
      bankIn: sumOrNull(rows.map((r) => r.bankIn)), bankOut: sumOrNull(rows.map((r) => r.bankOut)),
    } as M;
  });
  const regroup = (rec: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const k of keys) {
      const ms = of.get(k)!.map((i) => data.months[i]).filter((m) => m in rec);
      if (ms.length) out[k] = ms.reduce((n, m) => n + rec[m], 0);
    }
    return out;
  };
  return {
    ...data,
    months: keys,
    monthly,
    lines: data.lines.map((l) => ({ ...l, plan: regroup(l.plan), actual: regroup(l.actual) })),
    actualSource: keys.map((k) => (of.get(k)!.every((i) => data.actualSource[i] === 'WORKBOOK') ? 'WORKBOOK' : 'TALLY')),
    coverage,
  };
}
