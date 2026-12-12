'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUIStore } from '@/store/useUIStore';
import { cn } from '@/lib/utils';
import { TaskLink } from '@/components/tasks/TaskLink';

interface Item { id: string; humanId: string; title: string; status: string; dueDate: string; assignee: string | null; client: string | null; escalatedAt: string | null; toVineethAt: string | null; ackAt: string | null; goesToVineethAt: string | null }
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const muted = 'text-xs text-gray-500 dark:text-gray-400';
const primary = 'rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50';
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const days = (d: string) => Math.max(1, Math.floor((Date.now() - new Date(d).getTime()) / 864e5));

export default function EscalationsPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Escalations'); }, [setPageTitle]);
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['escalations'],
    queryFn: async (): Promise<{ canAck: boolean; items: Item[] }> => { const r = await fetch('/api/tasks/escalations'), j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load.'); return j.data; },
  });
  const open = (data?.items ?? []).filter((t) => !t.toVineethAt && !t.ackAt);
  const ack = async (ids: string[]) => {
    setBusy(true);
    try {
      const r = await fetch('/api/tasks/escalations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taskIds: ids }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not save.');
      toast.success(`${j.data.count} task${j.data.count === 1 ? '' : 's'} kept with you`); setPicked([]); qc.invalidateQueries({ queryKey: ['escalations'] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const state = (t: Item) => t.toVineethAt ? ['With Vineeth since ' + when(t.toVineethAt), 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300']
    : t.ackAt ? ['Arun is on it', 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300']
    : ['Goes to Vineeth ' + (t.goesToVineethAt ? when(t.goesToVineethAt) : ''), 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'];
  return (
    <div className="mx-auto flex max-w-screen-lg flex-col gap-3 pb-10">
      <p className="text-sm text-gray-600 dark:text-gray-300">Overdue tasks are escalated to Arun at 10 am and 10 pm. If Arun does not press &quot;I&apos;m on it&quot;, comment or update a task within 12 hours, it is escalated to Vineeth. A task leaves this list once it is done or given a new due date.</p>
      {data?.canAck && open.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <button className={primary} disabled={busy || !picked.length} onClick={() => ack(picked)}>I&apos;m on it ({picked.length})</button>
          <button className="text-sm text-violet-700 underline dark:text-violet-300" onClick={() => setPicked(picked.length === open.length ? [] : open.map((t) => t.id))}>{picked.length === open.length ? 'Clear' : 'Select all waiting'}</button>
        </div>
      ) : null}
      {error ? <div className={cn(card, 'text-sm text-red-700 dark:text-red-300')}>{(error as Error).message}</div> : null}
      {isLoading ? <div className={cn(card, muted)}>Loading…</div> : null}
      {data && !data.items.length ? <div className={cn(card, 'text-sm text-gray-700 dark:text-gray-100')}>No escalated tasks.</div> : null}
      {data?.items.map((t) => {
        const [label, tone] = state(t), waiting = !t.toVineethAt && !t.ackAt;
        return (
          <div key={t.id} className={cn(card, 'flex flex-wrap items-center gap-3')}>
            {data.canAck && waiting ? <input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id))} aria-label={`Select ${t.humanId}`} /> : null}
            <div className="min-w-0 flex-1">
              <TaskLink taskId={t.id} className="text-sm font-medium text-gray-900 hover:underline dark:text-white">{t.humanId} · {t.title}</TaskLink>
              <div className={muted}>{t.assignee ?? 'Unassigned'}{t.client ? ` · ${t.client}` : ''} · due {new Date(t.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ({days(t.dueDate)} day{days(t.dueDate) > 1 ? 's' : ''} overdue){t.escalatedAt ? ` · escalated ${when(t.escalatedAt)}` : ''}</div>
            </div>
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', tone)}>{label}</span>
            {data.canAck && waiting ? <button className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/15 dark:text-gray-100" disabled={busy} onClick={() => ack([t.id])}>I&apos;m on it</button> : null}
          </div>
        );
      })}
    </div>
  );
}
