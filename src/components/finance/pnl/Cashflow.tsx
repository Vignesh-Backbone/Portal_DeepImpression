'use client';

import { cn } from '@/lib/utils';
import { StatCard, inr } from '@/components/finance/ui';
import { monthName, type PnlData } from './usePnl';

type Month = PnlData['monthly'][number];

/** One month's money, split the way the cashflow sheet does: invoice, GST, TDS, what reaches the bank, what is owed in tax. */
export interface MonthSplit {
  actual: boolean;        // false = still the plan
  invoiced: number;       // before GST
  gstCharged: number;
  invoiceTotal: number;   // invoiced + GST
  tdsByClients: number;
  cashIn: number;         // invoiced − TDS (GST is passed on, so it is not ours)
  expenses: number;       // before GST
  gstOnBills: number;
  tdsOnVendors: number;
  vendorPay: number;      // expenses − TDS we hold back
  gstPayable: number;     // GST charged − GST on bills
  tdsPayable: number;     // TDS we hold back, paid to the government
  netCash: number;        // cashIn − expenses
}

export function splitOf(m: Month): MonthSplit {
  const actual = m.incomeActual != null && m.expenseActual != null && m.taxActual != null;
  const invoiced = actual ? m.incomeActual! : m.incomePlan;
  const expenses = actual ? m.expenseActual! : m.expensePlan;
  const t = actual ? m.taxActual! : m.taxPlan;
  return {
    actual, invoiced, expenses, ...t,
    invoiceTotal: invoiced + t.gstCharged,
    cashIn: invoiced - t.tdsByClients,
    vendorPay: expenses - t.tdsOnVendors,
    gstPayable: t.gstCharged - t.gstOnBills,
    tdsPayable: t.tdsOnVendors,
    netCash: invoiced - t.tdsByClients - expenses,
  };
}

type Key = Exclude<keyof MonthSplit, 'actual'>;
const ROWS: ({ head: string } | { key: Key; label: string; hint?: string; strong?: boolean; sign?: '−' | '+' })[] = [
  { head: 'Money in' },
  { key: 'invoiced', label: 'Invoice amount', hint: 'before GST' },
  { key: 'gstCharged', label: 'GST charged', hint: 'collected for the government', sign: '+' },
  { key: 'invoiceTotal', label: 'Invoice total', hint: 'what clients are billed' },
  { key: 'tdsByClients', label: 'TDS deducted by clients', hint: 'claimed back at tax filing', sign: '−' },
  { key: 'cashIn', label: 'Net cash in', hint: 'invoice amount − TDS', strong: true },
  { head: 'Money out' },
  { key: 'expenses', label: 'Expenses', hint: 'before GST' },
  { key: 'gstOnBills', label: 'GST paid on bills', hint: 'input credit', sign: '+' },
  { key: 'tdsOnVendors', label: 'TDS we deduct from vendors', sign: '−' },
  { key: 'vendorPay', label: 'Paid to vendors and staff', hint: 'expenses − TDS', strong: true },
  { head: 'Tax to pay' },
  { key: 'gstPayable', label: 'GST payable', hint: 'GST charged − GST on bills' },
  { key: 'tdsPayable', label: 'TDS payable', hint: 'the TDS we deducted' },
  { head: 'Left for the month' },
  { key: 'netCash', label: 'Net cash after TDS', hint: 'net cash in − expenses', strong: true },
];

const num = (n: number) => inr(Math.round(n));

/** Summary cards for the months that have actuals. */
export function CashflowCards({ data }: { data: PnlData }) {
  const done = data.monthly.map(splitOf).filter((s) => s.actual);
  if (!done.length) return null;
  const sum = (k: Key) => done.reduce((n, s) => n + s[k], 0);
  const note = `${done.length} month${done.length > 1 ? 's' : ''} of actuals`;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <StatCard label="Invoiced (before GST)" value={num(sum('invoiced'))} note={`With GST ${num(sum('invoiceTotal'))}`} />
      <StatCard label="TDS deducted by clients" value={num(sum('tdsByClients'))} note="Held back from our invoices" />
      <StatCard label="Net cash in" value={num(sum('cashIn'))} note="Invoice amount − TDS" />
      <StatCard label="GST payable" value={num(sum('gstPayable'))} note={`Charged ${num(sum('gstCharged'))} − on bills ${num(sum('gstOnBills'))}`} />
      <StatCard label="Net cash after TDS" value={num(sum('netCash'))} note={note} tone={sum('netCash') < 0 ? 'text-red-600' : 'text-green-600'} />
    </div>
  );
}

/** Every month side by side: invoice, GST, TDS, net cash, and the tax owed. Months without actuals show the plan in grey. */
export function Cashflow({ data, coverage = {} }: { data: PnlData; coverage?: Record<string, [number, number]> }) {
  const cols = data.monthly.map(splitOf);
  const done = cols.filter((s) => s.actual);
  const cell = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
      <table className="w-full min-w-[1500px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
          <tr>
            <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 text-left dark:bg-surface-dark-2">{data.months[0]?.length === 7 ? 'Per month' : 'Per period'} (₹)</th>
            {data.monthly.map((m, i) => (
              <th key={m.month} className="px-3 py-2.5 text-right">{monthName(m.month)}<span className={cn('block text-[10px] font-normal normal-case', cols[i].actual ? 'text-emerald-700' : 'text-gray-400')}>{cols[i].actual ? (coverage[m.month] && coverage[m.month][0] < coverage[m.month][1] ? `actual · ${coverage[m.month][0]} of ${coverage[m.month][1]} months` : 'actual') : 'plan'}</span></th>
            ))}
            <th className="px-3 py-2.5 text-right">Actual so far</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r, i) => 'head' in r ? (
            <tr key={i} className="border-t border-gray-200 bg-gray-50/60 dark:border-violet-900/40 dark:bg-white/[0.02]">
              <td colSpan={data.monthly.length + 2} className="sticky left-0 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-violet-300/55">{r.head}</td>
            </tr>
          ) : (
            <tr key={i} className={cn('border-t border-gray-100 dark:border-violet-900/30', r.strong && 'bg-violet-50/50 font-semibold dark:bg-violet-500/5')}>
              <td className="sticky left-0 z-10 bg-white px-3 py-2 dark:bg-surface-dark-3">
                <span className="text-gray-900 dark:text-white">{r.sign && <span className="mr-1 text-gray-400">{r.sign}</span>}{r.label}</span>
                {r.hint && <span className="block text-xs font-normal text-gray-400">{r.hint}</span>}
              </td>
              {cols.map((s, j) => (
                <td key={j} className={cn(cell, !s.actual ? 'text-gray-400' : s[r.key] < 0 ? 'text-red-600' : 'text-gray-900 dark:text-white')}>{num(s[r.key])}</td>
              ))}
              <td className={cn(cell, 'border-l border-gray-100 dark:border-violet-900/30', done.reduce((n, s) => n + s[r.key], 0) < 0 ? 'text-red-600' : 'text-gray-900 dark:text-white')}>{done.length ? num(done.reduce((n, s) => n + s[r.key], 0)) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-400 dark:border-violet-900/30">GST and TDS are worked out from each client&apos;s and each cost&apos;s own GST % and TDS % (set on the Income and Expenses views); export clients carry none. Months in grey have no actuals yet and show the plan. GST payable is what goes to the government after input credit, so it is not counted as cash left.</p>
    </div>
  );
}
