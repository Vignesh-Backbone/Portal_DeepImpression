'use client';

import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, monthName, type BooksData } from './useBooks';

const CELL = 'whitespace-nowrap px-3 py-2 text-right text-sm tabular-nums';
const signed = (n: number) => (n === 0 ? '—' : n < 0 ? `−${inr(Math.round(-n))}` : inr(Math.round(n)));
const tone = (n: number) => (n < 0 ? 'text-red-600 dark:text-red-400' : n > 0 ? 'text-green-700 dark:text-green-400' : 'text-gray-400');

/** The cash flow statement: opening balance, money in and out by kind, closing balance, month by month. From the bank only. */
export function CashflowTab({ data, go }: { data: BooksData; go: (t: 'bank', q?: Record<string, string>) => void }) {
  const c = data.cashflow;
  const [open, setOpen] = useState<Record<string, boolean>>({ IN: true, RUNNING: true, TAXES: true });
  if (!c.months.length) return <p className={cn(CARD, 'py-12 text-center text-sm text-gray-500')}>No bank statement covers FY {data.fyLabel} yet. Upload the statements under Uploads and the cash flow appears here.</p>;

  const last = c.months.length - 1;
  const moneyIn = c.sections.find((s) => s.key === 'IN')?.total ?? 0;
  const out = c.sections.filter((s) => s.key !== 'IN' && s.key !== 'FUNDING').reduce((n, s) => n + s.total, 0);
  const off = c.unexplained.some((u) => Math.abs(u) > 1);
  const row = 'border-b border-gray-50 dark:border-violet-900/20';
  const first = 'sticky left-0 z-10 bg-white px-4 py-2 text-left text-sm dark:bg-surface-dark-3';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Opened the year with" value={inr(c.opening[0])} note={`Start of ${monthName(c.months[0])}`} />
        <StatCard label="Came in from the business" value={inr(Math.round(moneyIn))} />
        <StatCard label="Went out" value={inr(Math.round(-out))} note="Salaries, taxes and PF, running costs" />
        <StatCard label="In the bank now" value={inr(c.closing[last])} note={`${c.netTotal < 0 ? 'Down' : 'Up'} ${inr(Math.abs(Math.round(c.netTotal)))} over the year so far`} tone={c.netTotal < 0 ? 'text-red-600 dark:text-red-400' : undefined} />
      </div>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <table className="w-full min-w-[900px] border-collapse">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
            <th className={cn(first, HEAD)}>Cash flow · FY {data.fyLabel}</th>
            {c.months.map((m) => <th key={m} className={cn(CELL, HEAD)}>{monthName(m)}</th>)}
            <th className={cn(CELL, HEAD)}>Year so far</th>
          </tr></thead>
          <tbody>
            <tr className={cn(row, 'bg-gray-50/70 dark:bg-white/5')}>
              <td className={cn(first, 'bg-gray-50 font-medium text-gray-900 dark:bg-surface-dark-2 dark:text-white')}>Opening balance</td>
              {c.opening.map((v, i) => <td key={i} className={cn(CELL, 'text-gray-900 dark:text-white')}>{inr(v == null ? null : Math.round(v))}</td>)}
              <td className={cn(CELL, 'text-gray-900 dark:text-white')}>{inr(c.opening[0] == null ? null : Math.round(c.opening[0]))}</td>
            </tr>
            {c.sections.map((s) => (
              <Fragment key={s.key}>
                {s.key === 'FUNDING' && (
                  <tr className={cn(row, 'bg-violet-50/60 dark:bg-violet-500/10')}>
                    <td className={cn(first, 'bg-violet-50 font-semibold text-gray-900 dark:bg-surface-dark-2 dark:text-white')}>Left from running the business</td>
                    {c.operations.map((v, i) => <td key={i} className={cn(CELL, 'font-semibold', tone(v))}>{signed(v)}</td>)}
                    <td className={cn(CELL, 'font-semibold', tone(c.operationsTotal))}>{signed(c.operationsTotal)}</td>
                  </tr>
                )}
                <tr className={cn(row, 'cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5')} onClick={() => setOpen((o) => ({ ...o, [s.key]: !o[s.key] }))}>
                  <td className={cn(first, 'font-medium text-gray-900 dark:text-white')}><span className="inline-flex items-center gap-1.5">{open[s.key] ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}{s.name}</span></td>
                  {s.values.map((v, i) => <td key={i} className={cn(CELL, 'font-medium', tone(v))}>{signed(v)}</td>)}
                  <td className={cn(CELL, 'font-medium', tone(s.total))}>{signed(s.total)}</td>
                </tr>
                {open[s.key] && s.rows.map((r) => (
                  <tr key={r.name} className={row}>
                    <td className={cn(first, 'pl-10 text-gray-600 dark:text-violet-200/70')}>{r.name}</td>
                    {r.values.map((v, i) => <td key={i} className={cn(CELL, 'text-gray-600 dark:text-violet-200/70')}>{v === 0 ? '' : <button className="hover:text-brand hover:underline" onClick={(e) => { e.stopPropagation(); go('bank', { month: c.months[i], cat: r.name }); }}>{signed(v)}</button>}</td>)}
                    <td className={cn(CELL, 'text-gray-600 dark:text-violet-200/70')}>{signed(r.total)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr className={cn(row, 'bg-gray-50/70 dark:bg-white/5')}>
              <td className={cn(first, 'bg-gray-50 font-semibold text-gray-900 dark:bg-surface-dark-2 dark:text-white')}>Change in the month</td>
              {c.net.map((v, i) => <td key={i} className={cn(CELL, 'font-semibold', tone(v))}>{signed(v)}</td>)}
              <td className={cn(CELL, 'font-semibold', tone(c.netTotal))}>{signed(c.netTotal)}</td>
            </tr>
            {off && (
              <tr className={row}>
                <td className={cn(first, 'text-amber-700 dark:text-amber-400')}>Not explained by the lines</td>
                {c.unexplained.map((v, i) => <td key={i} className={cn(CELL, 'text-amber-700 dark:text-amber-400')}>{Math.abs(v) > 1 ? signed(v) : ''}</td>)}
                <td className={CELL} />
              </tr>
            )}
            <tr className="bg-gray-100 dark:bg-white/10">
              <td className={cn(first, 'bg-gray-100 font-semibold text-gray-900 dark:bg-surface-dark-2 dark:text-white')}>Closing balance</td>
              {c.closing.map((v, i) => <td key={i} className={cn(CELL, 'font-semibold text-gray-900 dark:text-white')}>{inr(v == null ? null : Math.round(v))}</td>)}
              <td className={cn(CELL, 'font-semibold text-gray-900 dark:text-white')}>{inr(c.closing[last] == null ? null : Math.round(c.closing[last] as number))}</td>
            </tr>
          </tbody>
        </table>
        <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">
          From the bank statements only, so every rupee is counted once: opening balance plus the change in the month is the bank&apos;s own closing balance{off ? ', except where a row in amber shows a gap (a statement is missing some days)' : ''}. Money moved between your own accounts is left out. Click a figure to see its bank lines; a line under the wrong head can be moved there.
        </p>
      </div>
    </div>
  );
}
