'use client';

import { useEffect, useState } from 'react';
import { Home, Loader2, Move, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRequestLeaveChange } from '@/hooks/useWfh';
import { CHANGE_LABEL, checkLeaveChange, todayKeyIST, type ChangeKind } from '@/lib/wfh';
import { FIELD, LABEL, fmtSpan } from '@/components/attendance/WfhTab';
import type { Leave } from '@/types';

const OPTIONS: { kind: ChangeKind; icon: React.ElementType; hint: string }[] = [
  { kind: 'TO_WFH', icon: Home, hint: 'Plans changed and you can work after all. The days become work from home and no leave is used.' },
  { kind: 'CANCEL_DAYS', icon: XCircle, hint: 'You will be at work on those days. They become normal working days again.' },
  { kind: 'CHANGE_DATES', icon: Move, hint: 'Take the same leave on other dates. Only for a leave that has not started.' },
];

const key = (d: string | Date) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 10);

/**
 * Change an approved leave. The leave stays exactly as it is until any one admin approves the change,
 * so asking is always safe.
 */
export function LeaveChangeModal({ leave, onClose }: { leave: Leave; onClose: () => void }) {
  const today = todayKeyIST();
  const lf = key(leave.fromDate), lt = key(leave.toDate);
  const started = lf < today;
  const firstChangeable = started ? today : lf;

  const [kind, setKind] = useState<ChangeKind>('TO_WFH');
  const [from, setFrom] = useState(firstChangeable);
  const [to, setTo] = useState(lt);
  const [reason, setReason] = useState('');
  const send = useRequestLeaveChange(leave.id);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  // moving the leave starts from the same dates; switching or cancelling starts from the days still ahead
  function pick(k: ChangeKind) {
    setKind(k);
    if (k === 'CHANGE_DATES') { setFrom(lf); setTo(lt); } else { setFrom(firstChangeable); setTo(lt); }
  }

  const problem = checkLeaveChange(kind, { from: lf, to: lt }, { from, to }, today) ?? (reason.trim().length < 5 ? 'Say briefly why (at least 5 characters).' : null);
  const available = OPTIONS.filter((o) => o.kind !== 'CHANGE_DATES' || !started);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 overflow-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        onSubmit={(e) => { e.preventDefault(); if (!problem) send.mutate({ kind, fromDate: from, toDate: to, reason }, { onSuccess: onClose }); }}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 shadow-xl my-8"
        role="dialog" aria-label="Change this leave"
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-5">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">Change this leave</h2>
            <p className="text-sm text-gray-500 dark:text-violet-300/60 mt-0.5">{fmtSpan(lf, lt)} · {leave.days} day{leave.days === 1 ? '' : 's'}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2" role="radiogroup" aria-label="What do you want to do?">
            {available.map(({ kind: k, icon: Icon, hint }) => (
              <button
                key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => pick(k)}
                className={cn('w-full flex items-start gap-3 text-left rounded-xl border px-3.5 py-3 transition-colors', kind === k ? 'border-brand bg-brand/5' : 'border-gray-200 dark:border-violet-900/40 hover:bg-gray-50 dark:hover:bg-white/5')}
              >
                <Icon className={cn('w-4 h-4 mt-0.5 shrink-0', kind === k ? 'text-brand' : 'text-gray-400')} />
                <span>
                  <span className="block text-sm font-medium text-gray-900 dark:text-white">{CHANGE_LABEL[k]}</span>
                  <span className="block text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">{hint}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={LABEL} htmlFor="lc-from">{kind === 'CHANGE_DATES' ? 'New first day' : 'From'}</label>
              <input id="lc-from" type="date" min={firstChangeable} max={kind === 'CHANGE_DATES' ? undefined : lt} value={from}
                onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} className={FIELD} />
            </div>
            <div>
              <label className={LABEL} htmlFor="lc-to">{kind === 'CHANGE_DATES' ? 'New last day' : 'To'}</label>
              <input id="lc-to" type="date" min={from} max={kind === 'CHANGE_DATES' ? undefined : lt} value={to} onChange={(e) => setTo(e.target.value)} className={FIELD} />
            </div>
          </div>
          {started && <p className="text-xs text-gray-500 dark:text-violet-300/60">This leave has started, so only today and the days after can be changed.</p>}

          <div>
            <label className={LABEL} htmlFor="lc-why">Why</label>
            <textarea id="lc-why" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} placeholder="e.g. The trip was postponed, so I can work from home that week." className={cn(FIELD, 'resize-none')} />
          </div>

          {problem && reason.trim().length >= 5 && <p className="text-xs text-amber-700 dark:text-amber-400">{problem}</p>}
          <p className="text-xs text-gray-500 dark:text-violet-300/60">Your leave stays as it is until any one admin approves this.</p>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Not now</button>
            <button type="submit" disabled={!!problem || send.isPending} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">
              {send.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Send request
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
