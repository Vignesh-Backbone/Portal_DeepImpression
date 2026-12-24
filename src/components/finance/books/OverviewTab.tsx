'use client';

import { CheckCircle2, CircleDashed, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN, StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, NUM, TD, TH, dayName, monthLong, monthName, type BooksData, type BooksTab } from './useBooks';

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"><div className="h-full rounded-full" style={{ width: `${max ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0}%`, backgroundColor: color }} /></div>;
}

function Loaded({ ok, label, note }: { ok: boolean; label: string; note: string }) {
  return (
    <li className="flex items-start gap-2.5 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
      <span><span className="font-medium text-gray-900 dark:text-white">{label}</span> <span className="text-gray-500 dark:text-violet-300/55">{note}</span></span>
    </li>
  );
}

export function OverviewTab({ data, go }: { data: BooksData; go: (t: BooksTab, q?: Record<string, string>) => void }) {
  const months = data.monthly.filter((m) => m.has);
  const salaryMonths = data.salaries.months;
  const nothing = !data.lines.length && !salaryMonths.length && !data.tally.count;

  if (nothing) {
    return (
      <div className={cn(CARD, 'mx-auto max-w-xl py-12 text-center')}>
        <Upload className="mx-auto h-8 w-8 text-brand" />
        <h2 className="mt-3 text-lg font-semibold text-gray-900 dark:text-white">Nothing uploaded for FY {data.fyLabel} yet</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-violet-300/55">Finance is built only from real documents: bank statements, Razorpay salary registers and the Tally Day Book. Upload them and every page fills itself.</p>
        <button className={cn(BTN, 'mt-5')} onClick={() => go('uploads')}><Upload className="h-4 w-4" /> Upload documents</button>
      </div>
    );
  }

  const totalIn = months.reduce((n, m) => n + m.in, 0), totalOut = months.reduce((n, m) => n + m.out, 0);
  const inBank = data.accounts.reduce((n, a) => n + (a.closing ?? 0), 0);
  const through = data.accounts.reduce((d, a) => (a.to > d ? a.to : d), '');
  const max = Math.max(...months.flatMap((m) => [m.in, m.out]), 1);
  const out = data.breakdown.out, maxOut = out[0]?.amount ?? 1;
  const payers = data.breakdown.partiesIn.slice(0, 10), maxPay = payers[0]?.amount ?? 1;
  const lastPay = salaryMonths[salaryMonths.length - 1];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="In the bank" value={data.accounts.length ? inr(inBank) : '—'} note={data.accounts.length ? `As of ${dayName(through)} · ${data.accounts.map((a) => a.account).join(', ')}` : 'No bank statement yet'} />
        <StatCard label={`Money in · FY ${data.fyLabel}`} value={inr(Math.round(totalIn))} note={months.length ? `${monthName(months[0].month)} to ${dayName(through)}` : undefined} />
        <StatCard label={`Money out · FY ${data.fyLabel}`} value={inr(Math.round(totalOut))} note={data.breakdown.statutory ? `${inr(Math.round(data.breakdown.statutory))} of it is GST, TDS, PF and PT` : undefined} />
        <StatCard label="In less out" value={inr(Math.round(totalIn - totalOut))} tone={totalIn - totalOut < 0 ? 'text-red-600' : 'text-green-600'} note="From the bank statements" />
      </div>

      {months.length > 0 && (
        <div className={cn(CARD, 'overflow-x-auto p-0')}>
          <p className={cn(HEAD, 'px-4 pt-4')}>Month by month, from the bank</p>
          <table className="mt-2 w-full min-w-[640px]">
            <thead><tr className="border-b border-gray-100 dark:border-violet-900/30"><th className={TH}>Month</th><th className={cn(TH, 'w-1/3')} /><th className={cn(TH, 'text-right')}>In</th><th className={cn(TH, 'text-right')}>Out</th><th className={cn(TH, 'text-right')}>In less out</th><th className={cn(TH, 'text-right')}>Balance at month end</th></tr></thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="cursor-pointer border-b border-gray-50 last:border-0 hover:bg-gray-50 dark:border-violet-900/20 dark:hover:bg-white/5" onClick={() => go('bank', { month: m.month })}>
                  <td className={cn(TD, 'whitespace-nowrap font-medium text-gray-900 dark:text-white')}>{monthName(m.month)}</td>
                  <td className="px-3 py-2"><div className="space-y-1"><Bar value={m.in} max={max} color="#16a34a" /><Bar value={m.out} max={max} color="#ef4444" /></div></td>
                  <td className={NUM}>{inr(Math.round(m.in))}</td>
                  <td className={NUM}>{inr(Math.round(m.out))}</td>
                  <td className={cn(NUM, m.net < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400')}>{inr(Math.round(m.net))}</td>
                  <td className={NUM}>{inr(m.closing == null ? null : Math.round(m.closing))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className={HEAD}>Where the money went</p><button className="text-xs font-medium text-brand" onClick={() => go('bank', { dir: 'out' })}>All payments</button></div>
          {out.length === 0 ? <p className="text-sm text-gray-400">No payments yet.</p> : (
            <div className="space-y-2">{out.map((c) => (
              <button key={c.name} className="grid w-full grid-cols-[10.5rem_1fr_6.5rem] items-center gap-3 text-left text-sm hover:opacity-80" onClick={() => go('bank', { cat: c.name })}>
                <span className="truncate text-gray-700 dark:text-violet-200/70">{c.name}</span><Bar value={c.amount} max={maxOut} color="var(--color-brand, #2B246D)" /><span className="text-right tabular-nums text-gray-900 dark:text-white">{inr(Math.round(c.amount))}</span>
              </button>
            ))}</div>
          )}
        </div>

        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className={HEAD}>Who paid us</p><button className="text-xs font-medium text-brand" onClick={() => go('bank', { dir: 'in' })}>All receipts</button></div>
          {payers.length === 0 ? <p className="text-sm text-gray-400">No receipts yet.</p> : (
            <div className="space-y-2">{payers.map((c) => (
              <button key={c.name} className="grid w-full grid-cols-[10.5rem_1fr_6.5rem] items-center gap-3 text-left text-sm hover:opacity-80" onClick={() => go('bank', { q: c.name })} title={`${c.count} receipt${c.count === 1 ? '' : 's'}`}>
                <span className="truncate text-gray-700 dark:text-violet-200/70">{c.name}</span><Bar value={c.amount} max={maxPay} color="#16a34a" /><span className="text-right tabular-nums text-gray-900 dark:text-white">{inr(Math.round(c.amount))}</span>
              </button>
            ))}</div>
          )}
          {data.breakdown.partiesIn.length > 10 && <p className="mt-3 text-xs text-gray-400">And {data.breakdown.partiesIn.length - 10} more.</p>}
        </div>

        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className={HEAD}>Salaries</p><button className="text-xs font-medium text-brand" onClick={() => go('salaries')}>Salary registers</button></div>
          {!lastPay ? <p className="text-sm text-gray-400">No salary register uploaded yet.</p> : (
            <div className="space-y-2 text-sm">
              <p className="text-gray-500 dark:text-violet-300/55">{monthLong(lastPay.month)} · {lastPay.people} people</p>
              <div className="flex justify-between"><span className="text-gray-700 dark:text-violet-200/70">Gross salaries</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(lastPay.gross)}</span></div>
              <div className="flex justify-between"><span className="text-gray-700 dark:text-violet-200/70">Net pay to staff</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(lastPay.net)}</span></div>
              <div className="flex justify-between border-t border-gray-100 pt-2 font-medium dark:border-violet-900/30"><span className="text-gray-900 dark:text-white">Cost to the company</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(lastPay.cost)}</span></div>
            </div>
          )}
        </div>

        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className={HEAD}>What is loaded</p><button className="text-xs font-medium text-brand" onClick={() => go('uploads')}>Upload documents</button></div>
          <ul className="space-y-2.5">
            {data.accounts.length === 0 ? <Loaded ok={false} label="Bank statements" note="not uploaded yet" /> : data.accounts.map((a) => (
              <Loaded key={a.account} ok label={a.account} note={`${dayName(a.from)} to ${dayName(a.to)} · ${a.lines} lines`} />
            ))}
            <Loaded ok={salaryMonths.length > 0} label="Salary registers" note={salaryMonths.length ? salaryMonths.map((m) => monthName(m.month)).join(', ') : 'not uploaded yet'} />
            <Loaded ok={!!data.tally.through} label="Tally Day Book" note={data.tally.through ? `${dayName(data.tally.from)} to ${dayName(data.tally.through)}` : 'not uploaded yet'} />
          </ul>
        </div>
      </div>
    </div>
  );
}
