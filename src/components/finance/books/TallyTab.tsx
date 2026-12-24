'use client';

import { Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN, inr } from '@/components/finance/ui';
import { CARD, HEAD, NUM, TD, TH, dayName, monthName, type BooksData, type BooksTab } from './useBooks';

function Parties({ title, rows }: { title: string; rows: { name: string; amount: number; count: number }[] }) {
  return (
    <div className={CARD}>
      <p className={cn(HEAD, 'mb-3')}>{title}</p>
      {rows.length === 0 ? <p className="text-sm text-gray-400">None in this year&apos;s Day Book.</p> : (
        <ul className="space-y-1.5 text-sm">{rows.map((r) => (
          <li key={r.name} className="flex justify-between gap-4"><span className="truncate text-gray-700 dark:text-violet-200/70">{r.name} <span className="text-xs text-gray-400">({r.count})</span></span><span className="tabular-nums text-gray-900 dark:text-white">{inr(Math.round(r.amount))}</span></li>
        ))}</ul>
      )}
    </div>
  );
}

export function TallyTab({ data, go }: { data: BooksData; go: (t: BooksTab) => void }) {
  const t = data.tally;
  if (!t.count) {
    return (
      <div className={cn(CARD, 'mx-auto max-w-xl py-12 text-center')}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">No Tally data for FY {data.fyLabel} yet</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-violet-300/55">In Tally: Display → Day Book → set the period (Alt+F2) → Export (Alt+E) → Excel. Upload that file and this page shows sales, purchases, receipts and payments by month and by party.</p>
        <button className={cn(BTN, 'mt-5')} onClick={() => go('uploads')}><Upload className="h-4 w-4" /> Upload the Day Book</button>
      </div>
    );
  }
  const months = t.months.filter((m) => m.sales || m.purchases || m.receipts || m.payments || m.journals);
  const sum = (k: 'sales' | 'purchases' | 'receipts' | 'payments') => months.reduce((n, m) => n + m[k], 0);

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-500 dark:text-violet-300/55">Tally Day Book from {dayName(t.from)} to {dayName(t.through)} · {t.count} vouchers this year. Amounts are as booked in Tally (invoice value, with GST).</p>
      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <table className="w-full min-w-[640px]">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30"><th className={TH}>Month</th><th className={cn(TH, 'text-right')}>Sales</th><th className={cn(TH, 'text-right')}>Purchases</th><th className={cn(TH, 'text-right')}>Receipts</th><th className={cn(TH, 'text-right')}>Payments</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-b border-gray-50 dark:border-violet-900/20">
                <td className={cn(TD, 'font-medium text-gray-900 dark:text-white')}>{monthName(m.month)}</td>
                <td className={NUM}>{inr(Math.round(m.sales))}</td><td className={NUM}>{inr(Math.round(m.purchases))}</td><td className={NUM}>{inr(Math.round(m.receipts))}</td><td className={NUM}>{inr(Math.round(m.payments))}</td>
              </tr>
            ))}
            <tr className="bg-gray-50 font-semibold dark:bg-white/5"><td className={cn(TD, 'font-semibold text-gray-900 dark:text-white')}>Total</td><td className={NUM}>{inr(Math.round(sum('sales')))}</td><td className={NUM}>{inr(Math.round(sum('purchases')))}</td><td className={NUM}>{inr(Math.round(sum('receipts')))}</td><td className={NUM}>{inr(Math.round(sum('payments')))}</td></tr>
          </tbody>
        </table>
        <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">Sales are less credit notes; purchases are less debit notes.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Parties title="Sales by customer" rows={t.customers} />
        <Parties title="Purchases by vendor" rows={t.vendors} />
      </div>
    </div>
  );
}
