'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MONTH_NAMES } from '@/lib/constants';
import { formatIndianCurrency } from '@/lib/payroll';
import { cashOutAmount, fiscalYearLabel, fiscalYearOf, fiscalYearRangeText, istMonth, round, settleBalance } from '@/lib/leavePolicy';
import { useLeaveSettlement, useSettleLeave } from '@/hooks/useLeaveSettlement';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { SkeletonTable } from '@/components/shared/SkeletonTable';

const select = 'text-sm border border-gray-200 dark:border-violet-900/40 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand dark:bg-surface-dark-3 dark:text-white';

/** Payroll → Year-end leave: for each person, carry the balance forward or cash it out. */
export function LeaveSettlementPanel() {
  const current = fiscalYearOf(istMonth(new Date()));
  const [fy, setFy] = useState(current);
  const { data, isLoading, error } = useLeaveSettlement(fy);
  const settle = useSettleLeave();

  const [cash, setCash] = useState<Record<string, string>>({});
  const [payMonth, setPayMonth] = useState(4);
  const [payYear, setPayYear] = useState(fy + 1);
  const [confirm, setConfirm] = useState(false);

  // Start from what was already decided, otherwise carry everything forward.
  useEffect(() => {
    if (!data) return;
    setCash(Object.fromEntries(data.rows.map((r) => [r.userId, String(r.settled?.cashOut ?? 0)])));
    const decided = data.rows.find((r) => r.settled?.payMonth);
    setPayMonth(decided?.settled?.payMonth ?? data.payMonth);
    setPayYear(decided?.settled?.payYear ?? data.payYear);
  }, [data]);

  const rows = data?.rows ?? [];
  const days = (userId: string, closing: number) => settleBalance(closing, Number(cash[userId]) || 0);
  const totalCash = rows.reduce((n, r) => n + (r.basic != null ? cashOutAmount(days(r.userId, r.closing).cashOut, r.basic) : 0), 0);
  const nothingToChange = rows.every((r) => r.locked);

  function setAll(mode: 'carry' | 'cash') {
    setCash(Object.fromEntries(rows.map((r) => [r.userId, mode === 'cash' && r.basic != null && !r.locked ? String(r.closing) : r.locked ? String(r.settled?.cashOut ?? 0) : '0'])));
  }

  function save() {
    settle.mutate({
      fiscalYear: fy, payMonth, payYear,
      entries: rows.filter((r) => !r.locked).map((r) => ({ userId: r.userId, cashOutDays: days(r.userId, r.closing).cashOut })),
    }, { onSuccess: () => setConfirm(false) });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-5 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Year-end leave</h2>
          <select value={fy} onChange={(e) => setFy(Number(e.target.value))} className={select}>
            {[current - 1, current].map((y) => <option key={y} value={y}>{fiscalYearLabel(y)}</option>)}
          </select>
          <span className="text-xs text-gray-400 dark:text-violet-300/45">{fiscalYearRangeText(fy)}</span>
        </div>
        <p className="text-sm text-gray-600 dark:text-violet-200/70">
          Everyone earns 1.5 days of paid leave a month. At the end of the year, decide for each person how many of their unused days are
          <strong> cashed out</strong> (paid in salary) and the rest are <strong>carried forward</strong> into the next year.
          A cash-out day is paid as monthly basic ÷ 26.
        </p>
        {data && !data.canSettle && (
          <p className="text-sm text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2">
            This year ends on 31 March {fy + 1}. You can settle it from 1 March {fy + 1}; until then the table below is a preview.
          </p>
        )}
      </div>

      {isLoading ? <SkeletonTable rows={6} /> : error ? (
        <p className="text-sm text-status-absent">{(error as Error).message}</p>
      ) : (
        <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider bg-gray-50 dark:bg-surface-dark-3/50 border-b border-gray-100 dark:border-violet-900/40">
                <tr>
                  <th className="px-4 py-3 text-left">Employee</th>
                  <th className="px-4 py-3 text-right">Brought in</th>
                  <th className="px-4 py-3 text-right">Earned</th>
                  <th className="px-4 py-3 text-right">Taken</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-right">Cash out (days)</th>
                  <th className="px-4 py-3 text-right">Carry forward</th>
                  <th className="px-4 py-3 text-right">Cash-out pay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-violet-900/25">
                {rows.map((r) => {
                  const d = days(r.userId, r.closing);
                  const noSalary = r.basic == null;
                  return (
                    <tr key={r.userId}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900 dark:text-white">{r.name}</p>
                        <p className="text-xs text-gray-400 dark:text-violet-300/45">
                          {r.locked ? <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> Paid on a published payslip</span>
                            : r.settled ? <span className="inline-flex items-center gap-1 text-green-600 dark:text-green-400"><CheckCircle2 className="w-3 h-3" /> Settled</span>
                            : r.designation ?? ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.carriedIn}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.earned}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.used}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-gray-900 dark:text-white">{r.closing}</td>
                      <td className="px-4 py-3 text-right">
                        <input
                          type="number" min={0} max={r.closing} step={0.5}
                          value={cash[r.userId] ?? '0'}
                          disabled={r.locked || noSalary || r.closing === 0}
                          onChange={(e) => setCash((c) => ({ ...c, [r.userId]: e.target.value }))}
                          title={noSalary ? 'Set up a salary first' : undefined}
                          className="w-20 px-2 py-1 text-sm text-right bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-900 dark:text-white focus:ring-2 focus:ring-brand focus:outline-none disabled:opacity-50"
                        />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{d.carryForward}</td>
                      <td className={cn('px-4 py-3 text-right tabular-nums', d.cashOut > 0 ? 'text-gray-900 dark:text-white font-medium' : 'text-gray-400')}>
                        {noSalary ? 'No salary' : d.cashOut > 0 ? formatIndianCurrency(cashOutAmount(d.cashOut, r.basic as number)) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-3 flex-wrap px-4 py-4 border-t border-gray-100 dark:border-violet-900/40">
            <button onClick={() => setAll('carry')} disabled={nothingToChange} className="h-9 px-3 rounded-lg text-sm font-medium border border-gray-200 dark:border-violet-900/40 text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3 disabled:opacity-40">Carry forward all</button>
            <button onClick={() => setAll('cash')} disabled={nothingToChange} className="h-9 px-3 rounded-lg text-sm font-medium border border-gray-200 dark:border-violet-900/40 text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3 disabled:opacity-40">Cash out all</button>
            <div className="flex-1" />
            <span className="text-xs text-gray-500 dark:text-violet-300/55">Pay any cash-out with the salary of</span>
            <select value={payMonth} onChange={(e) => setPayMonth(Number(e.target.value))} className={select}>
              {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select value={payYear} onChange={(e) => setPayYear(Number(e.target.value))} className={select}>
              {[fy + 1, fy + 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button
              onClick={() => setConfirm(true)}
              disabled={!data?.canSettle || settle.isPending || nothingToChange}
              className="h-9 px-4 rounded-lg text-sm font-medium bg-brand text-white hover:bg-brand-hover disabled:opacity-40 active:scale-[0.98]"
            >Save year-end leave</button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        title={`Settle leave for ${fiscalYearLabel(fy)}?`}
        description={`Everyone's unused leave is carried forward, except ${round(rows.reduce((n, r) => n + days(r.userId, r.closing).cashOut, 0))} days cashed out (${formatIndianCurrency(totalCash)}), paid with the ${MONTH_NAMES[payMonth - 1]} ${payYear} salary. Each person is notified. You can change this until that payslip is published.`}
        confirmLabel={settle.isPending ? 'Saving…' : 'Yes, save'}
        onConfirm={save}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
