'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardList, FileText, KeyRound, Loader2, Plus, Rocket, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { ChecklistItem, Section } from '@/lib/joinerChecklist';

const SECTIONS: { id: Section; icon: React.ElementType }[] = [
  { id: 'Documents', icon: FileText },
  { id: 'Logins', icon: KeyRound },
  { id: 'First week', icon: Rocket },
];

interface Data { items: ChecklistItem[]; done: number; total: number; pct: number; canManage: boolean }

/**
 * The new-joiner checklist. On the HR page it is a full tab; on someone's own profile (compact) it shows
 * only while something is left, and disappears once everything is ticked.
 */
export function JoinerChecklist({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const qc = useQueryClient();
  const key = ['joiner-checklist', userId];
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Data | null> => { const r = await fetch(`/api/employees/${userId}/checklist`); return r.ok ? (await r.json()).data : null; },
  });
  const [adding, setAdding] = useState<Section | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  async function patch(body: object) {
    setBusy(true);
    try {
      const r = await fetch(`/api/employees/${userId}/checklist`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not save');
      qc.setQueryData(key, j.data);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  if (isLoading) return compact ? null : <div className="grid place-items-center py-10"><Loader2 className="size-5 animate-spin text-brand" /></div>;
  if (!data) return null;
  if (compact && data.pct === 100) return null;

  return (
    <div className={cn(compact && 'rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-surface-dark-3')}>
      <div className="mb-4 flex items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-lg bg-brand/10 text-brand"><ClipboardList className="size-[18px]" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">{compact ? 'Getting you set up' : 'New-joiner checklist'}</p>
          <p className="text-xs text-gray-500">{data.done} of {data.total} done</p>
        </div>
        <span className="text-sm font-semibold tabular-nums text-brand">{data.pct}%</span>
      </div>
      <div className="mb-5 h-2 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-500" style={{ width: `${data.pct}%` }} />
      </div>

      <div className={cn('grid gap-4', !compact && 'md:grid-cols-3')}>
        {SECTIONS.map(({ id, icon: Icon }) => {
          const items = data.items.filter((i) => i.section === id);
          if (compact && items.every((i) => i.done)) return null;
          return (
            <div key={id}>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500"><Icon className="size-3.5" /> {id}</p>
              <ul className="space-y-1">
                {items.map((i) => (
                  <li key={i.id} className="group flex items-start gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => patch({ op: 'toggle', itemId: i.id, done: !i.done })}
                      aria-pressed={i.done}
                      className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors', i.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-300 hover:border-brand dark:border-violet-900/60')}
                    >
                      {i.done && <Check className="size-3.5" />}
                    </button>
                    <span className={cn('min-w-0 flex-1 text-sm', i.done ? 'text-gray-400 line-through dark:text-violet-300/40' : 'text-gray-800 dark:text-violet-100')}>
                      {i.label}
                      {i.done && i.doneBy && !compact && <span className="ml-1 text-[11px] no-underline text-gray-400">· {i.doneBy}</span>}
                    </span>
                    {data.canManage && !compact && (
                      <button type="button" onClick={() => patch({ op: 'remove', itemId: i.id })} className="p-0.5 text-gray-300 opacity-0 hover:text-status-absent group-hover:opacity-100" title="Remove this step"><X className="size-3.5" /></button>
                    )}
                  </li>
                ))}
              </ul>
              {data.canManage && !compact && (adding === id ? (
                <form onSubmit={(e) => { e.preventDefault(); if (label.trim().length >= 2) { void patch({ op: 'add', section: id, label: label.trim() }); setLabel(''); setAdding(null); } }} className="mt-2 flex gap-1.5">
                  <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} maxLength={140} placeholder="New step" className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white" />
                  <button type="submit" className="rounded-md bg-brand px-2 text-xs font-medium text-white">Add</button>
                  <button type="button" onClick={() => setAdding(null)} className="px-1 text-xs text-gray-400">Cancel</button>
                </form>
              ) : (
                <button type="button" onClick={() => { setAdding(id); setLabel(''); }} className="mt-2 inline-flex items-center gap-1 text-xs text-gray-400 hover:text-brand"><Plus className="size-3.5" /> Add a step</button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
