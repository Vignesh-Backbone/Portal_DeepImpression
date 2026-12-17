'use client';

import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { MOVE_TYPES, movementsCsv, type Movement } from '@/lib/wms/locations';
import { cn } from '@/lib/utils';

const input = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#2B246D] dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-700 dark:text-violet-200';
const muted = 'text-gray-500 dark:text-violet-300/55';
const n = (v: number) => v.toLocaleString('en-IN');
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d);
const SHOW = 300;

/** Every stock movement (from one location to another), filtered by date, product, type and location, with a CSV download. */
export function MovementsReport({ moves, fileName = 'warehouse-movements', onUndo }: { moves: Movement[]; fileName?: string; onUndo?: (ref: string, what: string) => void }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [q, setQ] = useState(''), [type, setType] = useState(''), [place, setPlace] = useState('');
  const types = useMemo(() => [...new Set(moves.map((m) => m.type))].sort((a, b) => (MOVE_TYPES[a] ?? a).localeCompare(MOVE_TYPES[b] ?? b)), [moves]);
  const places = useMemo(() => [...new Set(moves.flatMap((m) => [m.from, m.to]))].filter((p) => !/^(Inward|Out ·|Returned by)/.test(p)).sort(), [moves]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return moves.filter((m) => (!from || m.date >= from) && (!to || m.date <= to) && (!type || m.type === type) && (!place || m.from === place || m.to === place) && (!s || `${m.code} ${m.name} ${m.ref} ${m.note}`.toLowerCase().includes(s)));
  }, [moves, from, to, q, type, place]);
  const units = shown.reduce((t, m) => t + m.qty, 0);
  const firstOf = useMemo(() => { const f = new Map<string, Movement>(); for (const m of moves) if (m.undo && !f.has(m.ref)) f.set(m.ref, m); return f; }, [moves]);
  const download = () => {
    const blob = new Blob([`﻿${movementsCsv(shown)}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${fileName}${from ? `-from-${from}` : ''}${to ? `-to-${to}` : ''}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className={cn('text-xs', muted)}>From<input type="date" aria-label="From date" className={cn(input, 'mt-1 block')} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className={cn('text-xs', muted)}>To<input type="date" aria-label="To date" className={cn(input, 'mt-1 block')} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className={cn('text-xs', muted)}>Type<select aria-label="Type" className={cn(input, 'mt-1 block')} value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option>{types.map((t) => <option key={t} value={t}>{MOVE_TYPES[t] ?? t}</option>)}</select></label>
        <label className={cn('text-xs', muted)}>Location<select aria-label="Location" className={cn(input, 'mt-1 block')} value={place} onChange={(e) => setPlace(e.target.value)}><option value="">All</option>{places.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className={cn('flex-1 text-xs', muted)}>Product, reference or note<input aria-label="Search" className={cn(input, 'mt-1 block w-full min-w-48')} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <button type="button" onClick={download} disabled={!shown.length} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-200 dark:hover:bg-white/5"><Download className="h-4 w-4" />Download CSV</button>
      </div>
      <p className={cn('text-xs', muted)}>{n(shown.length)} movement{shown.length === 1 ? '' : 's'} · {n(units)} units{shown.length > SHOW && ` · showing the newest ${SHOW} (the download has all)`}</p>
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
        <table className="w-full min-w-[900px]">
          <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Date</th><th className={th}>Type</th><th className={th}>Product</th><th className={cn(th, 'text-right')}>Units</th><th className={th}>From</th><th className={th}>To</th><th className={th}>Reference</th></tr></thead>
          <tbody>
            {shown.slice(0, SHOW).map((m) => (
              <tr key={`${m.id}-${m.ref}-${m.at}`} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20">
                <td className={cn(td, 'whitespace-nowrap')}>{day(m.date)}</td>
                <td className={td}>{MOVE_TYPES[m.type] ?? m.type}</td>
                <td className={td}>{m.name || m.code}<span className={cn('block text-xs', muted)}>{m.code}</span></td>
                <td className={cn(td, 'text-right font-medium text-gray-900 dark:text-white')}>{n(m.qty)}</td>
                <td className={td}>{m.from}</td>
                <td className={td}>{m.to}</td>
                <td className={cn(td, 'text-xs')}>{m.ref}{m.by && <span className={cn('block', muted)}>{m.by}</span>}{m.note && <span className={cn('block', muted)}>{m.note}</span>}{onUndo && m.undo && firstOf.get(m.ref) === m && <button type="button" className="mt-1 block font-medium text-red-600 hover:underline" onClick={() => onUndo(m.ref, `${MOVE_TYPES[m.type] ?? m.type} of ${m.name || m.code}`)}>Undo this entry</button>}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className={cn(td, 'py-8 text-center', muted)}>No movements match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
