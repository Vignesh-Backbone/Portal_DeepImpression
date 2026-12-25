'use client';

import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, dayName, dayShort, monthName, type BooksData } from './useBooks';

const CELL = 'whitespace-nowrap px-3 py-2 text-right text-sm tabular-nums';
const signed = (n: number) => (n === 0 ? '—' : n < 0 ? `−${inr(Math.round(-n))}` : inr(Math.round(n)));
const tone = (n: number) => (n < 0 ? 'text-red-600 dark:text-red-400' : n > 0 ? 'text-green-700 dark:text-green-400' : 'text-gray-400');

/** The cash flow statement: opening balance, money in and out by kind, closing balance, month by month. From the bank only. */
/** What is in the bank, less the taxes and PF it owes, is what is free to run the business on. */
function Available({ data, go }: { data: BooksData; go: (t: 'dues' | 'pending') => void }) {
  const p = data.position;
  const [open, setOpen] = useState(true);
  const line = 'flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm';
  const amt = 'whitespace-nowrap tabular-nums';
  const estimates = p.aside.some((a) => a.basis === 'ESTIMATE');
  return (
    <div className={cn(CARD, 'p-0')}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-4">
        <div>
          <p className={HEAD}>Cash available for day to day</p>
          <p className={cn('mt-1 text-3xl font-semibold tabular-nums', p.free < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400')}>{signed(p.free)}</p>
          <p className="mt-1 text-xs text-gray-500 dark:text-violet-300/55">{p.free < 0 ? 'The bank holds less than the taxes and PF it owes: there is no free cash today.' : 'What is in the bank after keeping aside the taxes and PF it owes.'} As of {dayName(p.asOf)}.</p>
        </div>
      </div>
      <div className="divide-y divide-gray-50 border-t border-gray-100 dark:divide-violet-900/20 dark:border-violet-900/30">
        <div className={line}><span className="font-medium text-gray-900 dark:text-white">In the bank</span><span className={cn(amt, 'font-medium text-gray-900 dark:text-white')}>{inr(Math.round(p.balance))}</span></div>
        <button type="button" className={cn(line, 'w-full text-left hover:bg-gray-50 dark:hover:bg-white/5')} onClick={() => setOpen((v) => !v)}>
          <span className="inline-flex items-center gap-1.5 font-medium text-gray-900 dark:text-white">{open ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}Kept aside: taxes and PF owed <span className="text-xs font-normal text-gray-400">not ours to spend</span></span>
          <span className={cn(amt, 'font-medium text-red-600 dark:text-red-400')}>{signed(-p.asideTotal)}</span>
        </button>
        {open && p.aside.map((a, i) => (
          <button type="button" key={`${a.name}${i}`} className={cn(line, 'w-full py-2 pl-10 text-left hover:bg-gray-50 dark:hover:bg-white/5')} onClick={() => go('dues')}>
            <span className="min-w-0 text-gray-600 dark:text-violet-200/70">
              {a.name}
              <span className={cn('ml-2 rounded px-1.5 py-0.5 text-[11px]', a.basis === 'ESTIMATE' ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-violet-200/70')}>{a.basis === 'ESTIMATE' ? 'estimate' : 'from the documents'}</span>
              <span className={cn('ml-2 text-xs', a.overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-gray-400')}>{a.due ? `due ${dayShort(a.due)}${a.overdue ? ', overdue' : ''}` : ''}</span>
              <span className="block text-xs text-gray-400">{a.note}</span>
            </span>
            <span className={cn(amt, 'text-gray-600 dark:text-violet-200/70')}>{a.basis === 'ESTIMATE' ? 'about ' : ''}{inr(Math.round(a.amount))}</span>
          </button>
        ))}
        {open && p.aside.length === 0 && <p className="px-4 py-2 pl-10 text-xs text-gray-400">Nothing is owed that the documents show.</p>}
        <div className={cn(line, 'bg-gray-50/70 dark:bg-white/5')}><span className="font-semibold text-gray-900 dark:text-white">Free for day to day</span><span className={cn(amt, 'font-semibold', tone(p.free))}>{signed(p.free)}</span></div>
        <button type="button" className={cn(line, 'w-full text-left hover:bg-gray-50 dark:hover:bg-white/5')} onClick={() => go('pending')}>
          <span className="text-gray-700 dark:text-violet-200/80">Payments already due out <span className="text-xs text-gray-400">{p.out.slice(0, 3).map((o) => o.name).join(', ')}{p.out.length > 3 ? ` and ${p.out.length - 3} more` : ''}</span></span>
          <span className={cn(amt, tone(-p.outTotal))}>{signed(-p.outTotal)}</span>
        </button>
        <button type="button" className={cn(line, 'w-full text-left hover:bg-gray-50 dark:hover:bg-white/5')} onClick={() => go('pending')}>
          <span className="text-gray-700 dark:text-violet-200/80">Expected in from clients <span className="text-xs text-gray-400">invoices in Tally not yet paid</span></span>
          <span className={cn(amt, tone(p.expectedIn))}>{signed(p.expectedIn)}</span>
        </button>
        <div className={cn(line, 'bg-gray-50/70 dark:bg-white/5')}><span className="font-semibold text-gray-900 dark:text-white">Where it lands if all of that moves</span><span className={cn(amt, 'font-semibold', tone(p.afterAll))}>{signed(p.afterAll)}</span></div>
      </div>
      <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">
        {estimates ? 'Lines marked estimate are worked out here because that month is not closed: they are replaced by the real figure when the salary register is uploaded or the return figure is typed in under Payable & paid. ' : ''}
        Taxes for months with no Tally Day Book and no typed figure cannot be seen here, so the true amount to keep aside may be higher.
      </p>
    </div>
  );
}

/** GST, TDS and PF side by side: what is owed, what was paid, and the TDS clients kept back from our invoices. */
function Taxes({ data }: { data: BooksData }) {
  const p = data.position;
  if (!p.taxes.length) return null;
  const first = 'sticky left-0 z-10 bg-white px-4 py-2 text-left text-sm dark:bg-surface-dark-3';
  const label = { OWED: 'owed', PAID: 'paid out', CREDIT: 'ours to claim' } as const;
  return (
    <div className={cn(CARD, 'overflow-x-auto p-0')}>
      <table className="w-full min-w-[900px] border-collapse">
        <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
          <th className={cn(first, HEAD)}>GST, TDS and PF · by the month they belong to</th>
          {p.taxMonths.map((m) => <th key={m} className={cn(CELL, HEAD)}>{monthName(m)}</th>)}
          <th className={cn(CELL, HEAD)}>Year so far</th>
        </tr></thead>
        <tbody>
          {p.taxes.map((r) => (
            <tr key={r.name} className="border-b border-gray-50 last:border-0 dark:border-violet-900/20">
              <td className={first}>
                <span className="font-medium text-gray-900 dark:text-white">{r.name}</span>
                <span className={cn('ml-2 rounded px-1.5 py-0.5 text-[11px]', r.kind === 'CREDIT' ? 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300' : r.kind === 'OWED' ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-violet-200/70')}>{label[r.kind]}</span>
                <span className="block text-xs text-gray-400">{r.note}</span>
              </td>
              {r.values.map((v, i) => <td key={i} className={cn(CELL, 'text-gray-700 dark:text-violet-200/80')}>{v == null ? <span className="text-gray-300 dark:text-violet-300/30">—</span> : inr(Math.round(v))}</td>)}
              <td className={cn(CELL, 'font-medium text-gray-900 dark:text-white')}>{r.total ? inr(Math.round(r.total)) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">
        A payment sits under the month it is for, not the month it left the bank: GST paid on 20 May is April&apos;s. A dash means the Desk has no document for that month. GST payable and vendor TDS payable are not in the Day Book: type them in under Payable &amp; paid. TDS clients held back is known only for invoices in Tally{data.pending.tallyFrom ? ` (from ${dayName(data.pending.tallyFrom)})` : ''}; Form 26AS has the full figure.
      </p>
    </div>
  );
}

export function CashflowTab({ data, go }: { data: BooksData; go: (t: 'bank' | 'dues' | 'pending', q?: Record<string, string>) => void }) {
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
      <Available data={data} go={go} />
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
      <Taxes data={data} />
    </div>
  );
}
