'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Home, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useCancelWfh, useMyWfh, useRequestWfh, type WfhRow } from '@/hooks/useWfh';
import { checkWfhRequest, todayKeyIST } from '@/lib/wfh';

export const FIELD = 'w-full px-3 py-2.5 text-sm bg-gray-50 dark:bg-surface-dark-2 border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-900 dark:text-white focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 dark:[color-scheme:dark]';
export const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5';

export const fmtDay = (iso: string) => format(parseISO(iso.slice(0, 10)), 'EEE d MMM');
export const fmtSpan = (from: string, to: string) => (from.slice(0, 10) === to.slice(0, 10) ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(to)}`);

function RequestForm() {
  const today = todayKeyIST();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const send = useRequestWfh();
  const problem = checkWfhRequest({ from, to }, today) ?? (reason.trim().length < 5 ? 'Say briefly why (at least 5 characters).' : null);

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!problem) send.mutate({ fromDate: from, toDate: to, reason }, { onSuccess: () => setReason('') }); }}
      className="space-y-4 max-w-lg"
    >
      <p className="text-sm text-gray-600 dark:text-violet-200/70">
        Planning to work from home? Ask here. Any one admin can approve it. It does not use any leave, and you clock in as usual on those days.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={LABEL} htmlFor="wfh-from">From</label>
          <input id="wfh-from" type="date" min={today} value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} className={FIELD} />
        </div>
        <div>
          <label className={LABEL} htmlFor="wfh-to">To</label>
          <input id="wfh-to" type="date" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} className={FIELD} />
        </div>
      </div>
      <div>
        <label className={LABEL} htmlFor="wfh-reason">Why</label>
        <textarea id="wfh-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} placeholder="e.g. Plumber visiting in the morning, so I will work from home." className={cn(FIELD, 'resize-none')} />
      </div>
      {problem && (from !== today || reason) && <p className="text-xs text-amber-700 dark:text-amber-400">{problem}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={!!problem || send.isPending} className="flex items-center gap-2 px-5 py-2 text-sm font-medium bg-brand hover:bg-brand-hover text-white rounded-lg transition-colors disabled:opacity-50 shadow-sm">
          {send.isPending && <Loader2 className="w-4 h-4 animate-spin" />} <Home className="w-4 h-4" /> Ask to work from home
        </button>
      </div>
    </form>
  );
}

function Row({ r }: { r: WfhRow }) {
  const cancel = useCancelWfh();
  const today = todayKeyIST();
  const canCancel = r.status === 'PENDING' || (r.status === 'APPROVED' && r.fromDate.slice(0, 10) >= today);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex-1 min-w-[200px]">
        <p className="text-sm font-medium text-gray-900 dark:text-white">{fmtSpan(r.fromDate, r.toDate)} <span className="font-normal text-gray-500 dark:text-violet-300/60">· {r.days} day{r.days === 1 ? '' : 's'}</span></p>
        <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">
          {r.source === 'FROM_LEAVE' ? 'Switched from a leave. ' : ''}{r.reason}
          {r.status === 'REJECTED' && r.remarks ? ` · Not approved: ${r.remarks}` : ''}
        </p>
      </div>
      <StatusBadge status={r.status.toLowerCase()} />
      {canCancel && (
        <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)} className="flex items-center gap-1 text-xs text-status-absent hover:bg-red-50 dark:hover:bg-red-900/20 px-2 py-1 rounded-md transition-colors">
          <X className="w-3 h-3" /> {r.status === 'PENDING' ? 'Withdraw' : 'Give back'}
        </button>
      )}
    </div>
  );
}

/** The "Work from home" tab on the Time Off page: ask for days, and see what you asked for. */
export function WfhTab() {
  const { data, isLoading, isError, refetch } = useMyWfh();
  return (
    <div className="space-y-8">
      <RequestForm />
      <section>
        <h3 className="text-sm font-semibold text-gray-800 dark:text-violet-100 mb-2">Your requests</h3>
        {isError ? (
          <p className="text-sm text-gray-500">Could not load them. <button type="button" className="text-brand underline" onClick={() => void refetch()}>Try again</button></p>
        ) : isLoading ? (
          <div className="h-20 rounded-xl bg-gray-100 dark:bg-surface-dark-2 animate-pulse" />
        ) : (data?.length ?? 0) === 0 ? (
          <p className="text-sm text-gray-400 dark:text-violet-300/50">You have not asked to work from home yet.</p>
        ) : (
          <div className="rounded-xl border border-gray-200 dark:border-violet-900/40 divide-y divide-gray-100 dark:divide-violet-900/25">
            {data!.map((r) => <Row key={r.id} r={r} />)}
          </div>
        )}
      </section>
    </div>
  );
}
