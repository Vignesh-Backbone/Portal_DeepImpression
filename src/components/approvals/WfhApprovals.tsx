'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Check, Home, Loader2, Move, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { fmtSpan } from '@/components/attendance/WfhTab';
import { leaveTypeLabel } from '@/lib/constants';
import { CHANGE_LABEL } from '@/lib/wfh';
import {
  useDecideLeaveChange, useDecideWfh, useWfhApprovals,
  type ChangeApprovalRow, type Person, type WfhApprovalRow,
} from '@/hooks/useWfh';

const KIND_ICON = { TO_WFH: Home, CANCEL_DAYS: XCircle, CHANGE_DATES: Move } as const;
const INPUT = 'h-8 flex-1 min-w-[160px] rounded-lg border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 px-3 text-xs text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand';

/** Approve, or reject with an optional reason. Shared by both kinds of request. */
function Decision({ busy, onDecide }: { busy: boolean; onDecide: (decision: 'APPROVE' | 'REJECT', remarks?: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  return rejecting ? (
    <div className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Reason (optional)" autoFocus className={INPUT} />
      <button type="button" disabled={busy} onClick={() => onDecide('REJECT', note.trim() || undefined)} className="h-8 px-3 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700 disabled:opacity-50">Confirm not approved</button>
      <button type="button" onClick={() => setRejecting(false)} className="text-xs text-gray-500">Back</button>
    </div>
  ) : (
    <div className="flex items-center gap-2">
      <button type="button" disabled={busy} onClick={() => onDecide('APPROVE')} className="flex items-center gap-1 h-8 px-3 text-xs font-medium bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve
      </button>
      <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="flex items-center gap-1 h-8 px-3 text-xs font-medium border border-gray-200 dark:border-violet-900/40 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Not now</button>
    </div>
  );
}

function Who({ p, when }: { p: Person; when: string }) {
  return (
    <div className="flex items-center gap-3 min-w-[180px]">
      <UserAvatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
      <div>
        <p className="text-sm font-medium text-gray-900 dark:text-white">{p.name}</p>
        <p className="text-xs text-gray-500 dark:text-violet-300/60">asked {format(parseISO(when), 'd MMM, h:mm a')}</p>
      </div>
    </div>
  );
}

function WfhCard({ r, pending }: { r: WfhApprovalRow; pending: boolean }) {
  const decide = useDecideWfh();
  return (
    <div className="px-4 py-3.5 flex flex-wrap items-center gap-x-5 gap-y-3">
      <Who p={r.user} when={r.createdAt} />
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5"><Home className="w-4 h-4 text-teal-600" /> Work from home · {fmtSpan(r.fromDate, r.toDate)} <span className="font-normal text-gray-500">({r.days} day{r.days === 1 ? '' : 's'})</span></p>
        <p className="text-xs text-gray-600 dark:text-violet-200/70 mt-0.5">{r.source === 'FROM_LEAVE' ? 'Switched from a leave. ' : ''}“{r.reason}”</p>
      </div>
      {pending
        ? <Decision busy={decide.isPending} onDecide={(decision, remarks) => decide.mutate({ id: r.id, decision, remarks })} />
        : <StatusBadge status={r.status.toLowerCase()} />}
    </div>
  );
}

function ChangeCard({ c, pending }: { c: ChangeApprovalRow; pending: boolean }) {
  const decide = useDecideLeaveChange();
  const Icon = KIND_ICON[c.kind];
  return (
    <div className="px-4 py-3.5 flex flex-wrap items-center gap-x-5 gap-y-3">
      <Who p={c.user} when={c.createdAt} />
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5"><Icon className="w-4 h-4 text-brand" /> {CHANGE_LABEL[c.kind]} · {fmtSpan(c.rangeFrom, c.rangeTo)}</p>
        <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">
          Their approved {leaveTypeLabel(c.leave.type)}: {fmtSpan(c.leave.fromDate, c.leave.toDate)}. It stays as it is until you approve.
        </p>
        <p className="text-xs text-gray-600 dark:text-violet-200/70 mt-0.5">“{c.reason}”</p>
      </div>
      {pending
        ? <Decision busy={decide.isPending} onDecide={(decision, remarks) => decide.mutate({ id: c.id, decision, remarks })} />
        : <StatusBadge status={c.status.toLowerCase()} />}
    </div>
  );
}

const box = 'rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-surface-dark-3 divide-y divide-gray-100 dark:divide-violet-900/25 overflow-hidden';

/** Admin tab: work from home requests and changes to approved leaves. Any one admin can decide. */
export function WfhApprovalsTab() {
  const { data, isLoading, isError, refetch } = useWfhApprovals();
  if (isError) return <p className="text-sm text-gray-500">Could not load the requests. <button type="button" className="text-brand underline" onClick={() => void refetch()}>Try again</button></p>;
  if (isLoading || !data) return <div className="h-40 rounded-2xl bg-gray-100 dark:bg-surface-dark-3 animate-pulse" />;

  const waiting = data.wfh.length + data.changes.length;
  const recent = [
    ...data.recentWfh.map((r) => ({ at: r.createdAt, node: <WfhCard key={`w${r.id}`} r={r} pending={false} /> })),
    ...data.recentChanges.map((c) => ({ at: c.createdAt, node: <ChangeCard key={`c${c.id}`} c={c} pending={false} /> })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold text-gray-800 dark:text-violet-100 mb-2">Needs a decision <span className="font-normal text-gray-400">· {waiting}</span></h2>
        {waiting === 0 ? (
          <div className="rounded-2xl border border-gray-200 dark:border-violet-900/40 p-8 text-center text-sm text-gray-400 dark:text-violet-300/50">Nothing is waiting.</div>
        ) : (
          <div className={cn(box)}>
            {data.changes.map((c) => <ChangeCard key={c.id} c={c} pending />)}
            {data.wfh.map((r) => <WfhCard key={r.id} r={r} pending />)}
          </div>
        )}
      </section>
      {recent.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-800 dark:text-violet-100 mb-2">Recently decided</h2>
          <div className={box}>{recent.map((x) => x.node)}</div>
        </section>
      )}
    </div>
  );
}
