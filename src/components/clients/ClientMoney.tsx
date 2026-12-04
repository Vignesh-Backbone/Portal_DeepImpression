'use client';

import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { ArrowRight, Banknote } from 'lucide-react';
import { useClientMoney } from '@/hooks/useClientProfile';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Admin only: what this client has paid, taken from Finance. */
export function ClientMoney({ clientId }: { clientId: string }) {
  const { data, isLoading } = useClientMoney(clientId, true);
  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5"><Banknote className="w-3.5 h-3.5" /> Money (admins only)</p>
        <Link href="/finance" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">Open in Finance <ArrowRight className="w-3 h-3" /></Link>
      </div>
      {isLoading ? <div className="h-12 rounded-lg bg-gray-100 dark:bg-surface-dark-2 animate-pulse" /> : data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div><p className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{inr(data.receivedThisYear)}</p><p className="text-xs text-gray-500 dark:text-violet-300/60">received in {data.financialYear} · {data.paymentsThisYear} payment{data.paymentsThisYear === 1 ? '' : 's'}</p></div>
            <div><p className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{inr(data.receivedAllTime)}</p><p className="text-xs text-gray-500 dark:text-violet-300/60">received in all</p></div>
            <div><p className="text-2xl font-semibold text-gray-900 dark:text-white">{data.lastPaymentOn ? format(parseISO(data.lastPaymentOn), 'd MMM yyyy') : '—'}</p><p className="text-xs text-gray-500 dark:text-violet-300/60">last payment</p></div>
          </div>
          <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-3">Matched in Finance by the name &ldquo;{data.party}&rdquo; in &ldquo;Received from&rdquo;. If this client is entered under another name, no payments will show here.</p>
        </>
      )}
    </div>
  );
}
