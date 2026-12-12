'use client';

import { useState } from 'react';
import { addMonths, format, parseISO } from 'date-fns';
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD } from '@/components/clients/ClientTimeline';
import { useDeleteDeliverable, useDeliverables, useSaveDeliverable, type DeliverableLine } from '@/hooks/useClientProfile';
import { parseKeywords } from '@/lib/clientRules';
import { TaskLink } from '@/components/tasks/TaskLink';

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';
const BAR = { DONE: 'bg-emerald-500', ON_TRACK: 'bg-brand', BEHIND: 'bg-amber-500' } as const;
const CHIP = {
  DONE: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', ON_TRACK: 'bg-brand/10 text-brand', BEHIND: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
} as const;
const WORDS = { DONE: 'Delivered', ON_TRACK: 'On track', BEHIND: 'Behind' } as const;

function LineForm({ clientId, initial, onClose }: { clientId: string; initial?: DeliverableLine; onClose: () => void }) {
  const save = useSaveDeliverable(clientId, initial?.id);
  const [label, setLabel] = useState(initial?.label ?? '');
  const [perMonth, setPerMonth] = useState(String(initial?.perMonth ?? 12));
  const [words, setWords] = useState((initial?.keywords ?? []).join(', '));
  const n = Number(perMonth);
  const ok = label.trim().length > 0 && Number.isInteger(n) && n >= 1 && n <= 500;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate({ label: label.trim(), perMonth: n, keywords: parseKeywords(words) }, { onSuccess: onClose }); }}
      className="rounded-xl border border-brand/30 bg-brand/5 p-4 grid grid-cols-1 sm:grid-cols-6 gap-3">
      <div className="sm:col-span-3"><label className={LABEL}>What we promised</label><input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Instagram posts" className={FIELD} /></div>
      <div><label className={LABEL}>Per month</label><input type="number" min={1} max={500} value={perMonth} onChange={(e) => setPerMonth(e.target.value)} className={FIELD} /></div>
      <div className="sm:col-span-2"><label className={LABEL}>Counts a task if its title has…</label><input value={words} onChange={(e) => setWords(e.target.value)} placeholder="post, carousel" className={FIELD} /></div>
      <p className="sm:col-span-6 text-xs text-gray-500 dark:text-violet-300/60">Separate words with commas. Leave it empty and every task finished for this client that month counts. A task counts when it moves to Done or Closed.</p>
      <div className="sm:col-span-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
        <button type="submit" disabled={!ok || save.isPending} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">{save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save</button>
      </div>
    </form>
  );
}

function Line({ clientId, l, canManage, onEdit }: { clientId: string; l: DeliverableLine; canManage: boolean; onEdit: () => void }) {
  const del = useDeleteDeliverable(clientId);
  const [open, setOpen] = useState(false);
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex-1 min-w-[200px]">
          <p className="text-sm font-medium text-gray-900 dark:text-white">{l.label}{l.keywords.length > 0 && <span className="font-normal text-gray-500 dark:text-violet-300/60"> · titles with {l.keywords.join(', ')}</span>}</p>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-2 flex-1 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden" role="progressbar" aria-valuenow={l.delivered} aria-valuemin={0} aria-valuemax={l.perMonth} aria-label={`${l.label}: ${l.delivered} of ${l.perMonth}`}>
              <div className={cn('h-full rounded-full transition-all', BAR[l.status])} style={{ width: `${l.pct}%` }} />
            </div>
            <span className="text-sm tabular-nums text-gray-900 dark:text-white w-16 text-right">{l.delivered} / {l.perMonth}</span>
          </div>
        </div>
        <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium', CHIP[l.status])}>{WORDS[l.status]}</span>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-brand dark:text-violet-300/70"><ChevronDown className={cn('w-3.5 h-3.5 transition-transform', open && 'rotate-180')} /> Tasks counted</button>
        {canManage && (
          <span className="flex items-center gap-1">
            <button type="button" onClick={onEdit} className="p-1.5 text-gray-400 hover:text-gray-800 dark:hover:text-white" aria-label={`Edit ${l.label}`}><Pencil className="w-4 h-4" /></button>
            <button type="button" disabled={del.isPending} onClick={() => { if (window.confirm(`Remove "${l.label}" from the monthly plan?`)) del.mutate(l.id); }} className="p-1.5 text-gray-400 hover:text-status-absent" aria-label={`Remove ${l.label}`}><Trash2 className="w-4 h-4" /></button>
          </span>
        )}
      </div>
      {open && (
        <ul className="mt-3 ml-1 space-y-1 text-[13px]">
          {l.matches.length === 0 ? <li className="text-gray-500 dark:text-violet-300/60">No finished tasks match yet this month.</li>
            : l.matches.map((m) => <li key={m.id}><TaskLink taskId={m.id} className="text-gray-700 dark:text-gray-100/85 hover:text-brand hover:underline"><span className="font-mono text-xs text-gray-400 mr-1.5">{m.humanId}</span>{m.title}</TaskLink></li>)}
          {l.delivered > l.matches.length && <li className="text-xs text-gray-500">…and {l.delivered - l.matches.length} more</li>}
        </ul>
      )}
    </li>
  );
}

/** What we promised each month against what was finished, counted from tasks, with the tasks listed so it can be checked. */
export function ClientDeliverables({ clientId, canManage }: { clientId: string; canManage: boolean }) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { data, isLoading, isError, refetch } = useDeliverables(clientId, month);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const shift = (n: number) => setMonth(format(addMonths(parseISO(`${month}-01`), n), 'yyyy-MM'));
  const lines = data?.lines ?? [];

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5"><CalendarCheck className="w-3.5 h-3.5" /> Monthly work: promised vs delivered</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10" aria-label="Previous month"><ChevronLeft className="w-4 h-4" /></button>
          <span className="w-32 text-center text-sm font-medium text-gray-900 dark:text-white">{format(parseISO(`${month}-01`), 'MMMM yyyy')}</span>
          <button type="button" disabled={month >= thisMonth} onClick={() => shift(1)} className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-30" aria-label="Next month"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      {isError ? <p className="text-sm text-gray-500 py-6">Could not load this. <button type="button" className="text-brand underline" onClick={() => void refetch()}>Try again</button></p>
        : isLoading ? <div className="h-24 rounded-lg bg-gray-100 dark:bg-surface-dark-2 animate-pulse mt-3" />
        : lines.length === 0 && editing !== 'new' ? (
          <p className="text-sm text-gray-500 dark:text-violet-300/60 py-6">
            Nothing promised yet.{canManage ? ' Add what this client gets each month, for example "12 Instagram posts" or "4 reels", and the portal counts what was finished.' : ''}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-violet-900/25">
            {lines.map((l) => (
              <div key={l.id}>
                {editing === l.id ? <div className="py-3"><LineForm clientId={clientId} initial={l} onClose={() => setEditing(null)} /></div> : <Line clientId={clientId} l={l} canManage={canManage} onEdit={() => setEditing(l.id)} />}
              </div>
            ))}
          </ul>
        )}

      {editing === 'new' && <div className="mt-3"><LineForm clientId={clientId} onClose={() => setEditing(null)} /></div>}
      {canManage && editing !== 'new' && (
        <button type="button" onClick={() => setEditing('new')} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"><Plus className="w-3.5 h-3.5" /> Add a monthly promise</button>
      )}
    </div>
  );
}
