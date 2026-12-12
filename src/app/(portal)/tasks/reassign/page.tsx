'use client';

/** Task reassignment requests. Arun (and admins) approve them and pick the new person; everyone else sees their own. */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUIStore } from '@/store/useUIStore';
import { useEmployeeList } from '@/hooks/useTasks';
import { cn } from '@/lib/utils';
import { TaskLink } from '@/components/tasks/TaskLink';

interface Item {
  id: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; reason: string; note: string | null; createdAt: string; decidedAt: string | null;
  task: { id: string; humanId: string; title: string; client: string | null; dueDate: string | null; status: string } | null;
  from: { id: string; name: string }; suggested: { id: string; name: string } | null; newPerson: string | null; decidedBy: string | null;
}
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const muted = 'text-xs text-gray-500 dark:text-violet-300/55';
const field = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-white/15 dark:bg-white/5 dark:text-white';
const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function Decide({ it, onDone }: { it: Item; onDone: () => void }) {
  const { data: employees = [] } = useEmployeeList();
  const [to, setTo] = useState(it.suggested?.id ?? ''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const act = async (action: 'approve' | 'reject') => {
    setBusy(true);
    try {
      const r = await fetch(`/api/task-reassign/${it.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'approve' ? { action, toId: to, note: note || undefined } : { action, note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not save.');
      toast.success(action === 'approve' ? `Reassigned to ${j.data.to}` : 'Turned down'); onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <select className={field} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Give the task to">
        <option value="">Give it to…</option>
        {employees.filter((e) => e.id !== it.from.id).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
      <input className={cn(field, 'min-w-56 flex-1')} placeholder="Note (needed to turn it down)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      <button disabled={busy || !to} onClick={() => act('approve')} className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Approve and reassign</button>
      <button disabled={busy || note.trim().length < 3} onClick={() => act('reject')} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 disabled:opacity-50 dark:border-white/10 dark:text-gray-100">Turn down</button>
    </div>
  );
}

export default function ReassignPage() {
  const { setPageTitle } = useUIStore();
  const qc = useQueryClient();
  const [all, setAll] = useState(false);
  useEffect(() => { setPageTitle('Task reassignment'); }, [setPageTitle]);
  const { data, isLoading } = useQuery({
    queryKey: ['task-reassign', all],
    queryFn: async (): Promise<{ decider: boolean; items: Item[] }> => { const r = await fetch(`/api/task-reassign${all ? '?status=ALL' : ''}`), j = await r.json(); if (!r.ok) throw new Error(j.error); return j.data; },
  });
  const done = () => qc.invalidateQueries({ queryKey: ['task-reassign'] });

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 pb-10">
      <div className={cn(card, 'flex flex-wrap items-center justify-between gap-2')}>
        <div>
          <div className="text-base font-semibold text-gray-900 dark:text-white">Task reassignment</div>
          <div className={muted}>{data?.decider ? 'Tasks people say are not theirs. Pick who should take each one, or turn it down with a note.' : 'Your requests to move a task to someone else. Arun decides them.'}</div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-100"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show decided ones</label>
      </div>
      {isLoading ? <div className={cn(card, muted)}>Loading…</div> : null}
      {data && !data.items.length ? <div className={cn(card, 'text-sm text-gray-700 dark:text-gray-100')}>Nothing waiting.</div> : null}
      {data?.items.map((it) => (
        <div key={it.id} className={card}>
          <div className="flex flex-wrap items-center gap-2">
            {it.task ? <TaskLink taskId={it.task.id} className="text-sm font-semibold text-violet-700 underline dark:text-violet-300">{it.task.humanId}</TaskLink> : null}
            <span className="text-sm font-medium text-gray-900 dark:text-white">{it.task?.title ?? 'Task removed'}</span>
            {it.task?.client ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-white/10 dark:text-violet-200">{it.task.client}</span> : null}
            <span className={cn('ml-auto rounded-full px-2 py-0.5 text-xs font-medium', it.status === 'PENDING' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' : it.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300')}>{it.status === 'PENDING' ? 'Waiting' : it.status === 'APPROVED' ? `Moved to ${it.newPerson ?? '—'}` : 'Turned down'}</span>
          </div>
          <div className="mt-1 text-sm text-gray-700 dark:text-gray-100"><b>{it.from.name}</b>: {it.reason}</div>
          <div className={cn(muted, 'mt-1')}>Asked {when(it.createdAt)}{it.suggested ? ` · suggests ${it.suggested.name}` : ''}{it.task?.dueDate ? ` · due ${when(it.task.dueDate)}` : ''}{it.decidedBy ? ` · decided by ${it.decidedBy} ${when(it.decidedAt)}` : ''}{it.note ? ` · note: ${it.note}` : ''}</div>
          {data.decider && it.status === 'PENDING' ? <Decide it={it} onDone={done} /> : null}
        </div>
      ))}
    </div>
  );
}
