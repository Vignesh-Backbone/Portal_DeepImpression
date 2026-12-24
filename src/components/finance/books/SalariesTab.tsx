'use client';

import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Pair } from '@/lib/finance/books/payroll';
import { StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, NUM, TD, TH, dayShort, monthLong, monthName, type BooksData } from './useBooks';

const Pairs = ({ title, items, sign = '' }: { title: string; items: Pair[]; sign?: string }) => (items.length === 0 ? null : (
  <div>
    <p className={HEAD}>{title}</p>
    <ul className="mt-1 space-y-0.5 text-sm">{items.map(([k, v], i) => <li key={`${k}${i}`} className="flex justify-between gap-6"><span className="text-gray-600 dark:text-violet-200/70">{k}</span><span className="tabular-nums text-gray-900 dark:text-white">{sign}{inr(v)}</span></li>)}</ul>
  </div>
));

export function SalariesTab({ data }: { data: BooksData }) {
  const months = data.salaries.months;
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!months.length) return <p className={cn(CARD, 'py-12 text-center text-sm text-gray-500')}>No salary register covers FY {data.fyLabel} yet. Download the Salary Register from Razorpay Payroll for each month and upload it under Uploads.</p>;

  const month = picked && months.some((m) => m.month === picked) ? picked : months[months.length - 1].month;
  const t = months.find((m) => m.month === month)!;
  const lines = data.salaries.registers[month] ?? [];
  const hasBank = data.lines.length > 0;

  return (
    <div className="space-y-5">
      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <p className={cn(HEAD, 'px-4 pt-4')}>Every month, beside the bank</p>
        <table className="mt-2 w-full min-w-[860px]">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
            <th className={TH}>Month</th><th className={cn(TH, 'text-right')}>People</th><th className={cn(TH, 'text-right')}>Gross</th><th className={cn(TH, 'text-right')}>Net pay</th><th className={cn(TH, 'text-right')}>TDS</th><th className={cn(TH, 'text-right')}>Cost to company</th><th className={cn(TH, 'text-right')}>Due to Razorpay</th><th className={cn(TH, 'text-right')}>Sent from bank</th><th className={cn(TH, 'text-right')}>Difference</th>
          </tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className={cn('cursor-pointer border-b border-gray-50 last:border-0 hover:bg-gray-50 dark:border-violet-900/20 dark:hover:bg-white/5', m.month === month && 'bg-violet-50/60 dark:bg-violet-500/10')} onClick={() => { setPicked(m.month); setOpen(null); }}>
                <td className={cn(TD, 'whitespace-nowrap font-medium text-gray-900 dark:text-white')}>{monthName(m.month)}</td>
                <td className={NUM}>{m.people}</td><td className={NUM}>{inr(m.gross)}</td><td className={NUM}>{inr(m.net)}</td><td className={NUM}>{inr(m.tds)}</td><td className={NUM}>{inr(m.cost)}</td>
                <td className={NUM}>{inr(m.expected)}</td>
                <td className={NUM} title={hasBank ? `${m.payments} transfer${m.payments === 1 ? '' : 's'}, ${dayShort(m.from)} to ${dayShort(m.to)}` : undefined}>{hasBank && m.payments ? inr(m.paid) : '—'}</td>
                <td className={cn(NUM, hasBank && m.payments && Math.abs(m.gap) > 5000 ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-violet-300/55')}>{hasBank && m.payments ? `${m.gap > 0 ? '+' : ''}${inr(m.gap)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">
          Due to Razorpay = net pay + TDS + professional tax (Razorpay pays the staff and deposits the two taxes). Sent from bank = the bank lines under Salaries from the last days of the month to the 20th of the next. A small difference is Razorpay&apos;s fee or rounding; a large one (in amber) is worth opening in Bank. PF, TDS and professional tax, each against what was paid, are under Payable &amp; paid.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={`Gross · ${monthName(month)}`} value={inr(t.gross)} note={`${t.people} people`} />
        <StatCard label="Net pay to staff" value={inr(t.net)} note={t.extras ? `Includes ${inr(t.extras)} paid on top (reimbursements)` : undefined} />
        <StatCard label="Held back" value={inr(t.pf + t.tds + t.pt + t.otherDeductions)} note={`PF ${inr(t.pf)} · TDS ${inr(t.tds)} · PT ${inr(t.pt)}${t.otherDeductions ? ` · other ${inr(t.otherDeductions)}` : ''}`} />
        <StatCard label="Cost to the company" value={inr(t.cost)} note={`Gross + employer PF ${inr(t.employerPf)}${t.extras ? ' + reimbursements' : ''}`} />
      </div>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <p className={cn(HEAD, 'px-4 pt-4')}>Salary register · {monthLong(month)}</p>
        <table className="mt-2 w-full min-w-[860px]">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
            <th className={TH}>Employee</th><th className={cn(TH, 'text-right')}>Days</th><th className={cn(TH, 'text-right')}>Gross</th><th className={cn(TH, 'text-right')}>PF</th><th className={cn(TH, 'text-right')}>TDS</th><th className={cn(TH, 'text-right')}>PT</th><th className={cn(TH, 'text-right')}>Other</th><th className={cn(TH, 'text-right')}>On top</th><th className={cn(TH, 'text-right')}>Net pay</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => {
              const s = l, isOpen = open === l.code;
              return (
                <Fragment key={l.code}>
                  <tr className="cursor-pointer border-b border-gray-50 hover:bg-gray-50 dark:border-violet-900/20 dark:hover:bg-white/5" onClick={() => setOpen(isOpen ? null : l.code)}>
                    <td className={cn(TD, 'whitespace-nowrap')}><span className="inline-flex items-center gap-1.5 font-medium text-gray-900 dark:text-white">{isOpen ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}{l.name}</span> <span className="text-xs text-gray-400">{l.code}</span></td>
                    <td className={NUM}>{l.days ?? '—'}</td><td className={NUM}>{inr(l.gross)}</td>
                    <td className={NUM}>{s.pf ? inr(s.pf) : ''}</td><td className={NUM}>{s.tds ? inr(s.tds) : ''}</td><td className={NUM}>{s.pt ? inr(s.pt) : ''}</td><td className={NUM}>{s.otherDeductions ? inr(s.otherDeductions) : ''}</td><td className={NUM}>{s.onTop ? inr(s.onTop) : ''}</td>
                    <td className={cn(NUM, 'font-semibold')}>{inr(l.net)}</td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-gray-50 bg-gray-50/60 dark:border-violet-900/20 dark:bg-white/5"><td colSpan={9} className="px-9 py-3">
                      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                        <Pairs title="Earned" items={l.earnings} /><Pairs title="Taken off" items={l.deductions} sign="−" /><Pairs title="Paid on top" items={l.extras} /><Pairs title="Paid by the company" items={l.employer} />
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
            <tr className="bg-gray-50 font-semibold dark:bg-white/5">
              <td className={cn(TD, 'font-semibold text-gray-900 dark:text-white')}>Total</td><td className={NUM} /><td className={NUM}>{inr(t.gross)}</td><td className={NUM}>{inr(t.pf)}</td><td className={NUM}>{inr(t.tds)}</td><td className={NUM}>{inr(t.pt)}</td><td className={NUM}>{inr(t.otherDeductions)}</td><td className={NUM}>{t.extras ? inr(t.extras) : ''}</td><td className={NUM}>{inr(t.net)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
