'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { TASK_STATUS_CONFIG } from '@/lib/taskStatusConfig';
import { buildTaskGrid, dayKey, isOverdue, NOBODY } from '@/lib/taskGrid';
import type { Task } from '@/types';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const shortDay = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Team view: one column per person, one row per brand, each open task in the cell where they meet.
 * Read it across to see what a brand has open and who holds it; read it down to see one person's load.
 */
export function TeamGrid({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  const today = dayKey(new Date());
  const grid = useMemo(() => buildTaskGrid(tasks, today), [tasks, today]);

  if (!grid.total) return <div className="flex flex-1 items-center justify-center p-10 text-sm text-gray-400 dark:text-violet-300/45">No open tasks match these filters.</div>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-2 pt-3 text-xs text-gray-500 dark:text-violet-300/60 md:px-6">
        <span><b className="font-semibold text-gray-900 dark:text-white">{grid.total}</b> open tasks · {grid.people.filter((p) => p.id !== NOBODY).length} people · {grid.brands.length} brands</span>
        {grid.overdue > 0 && <span className="font-medium text-rose-600 dark:text-rose-400">{grid.overdue} overdue</span>}
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {(['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'] as const).map((s) => (
            <span key={s} className="inline-flex items-center gap-1"><i className={cn('h-2 w-2 rounded-full', TASK_STATUS_CONFIG[s].dotColor)} />{TASK_STATUS_CONFIG[s].label}</span>
          ))}
        </span>
        <span className="text-gray-400 dark:text-violet-300/40">Done and closed tasks are not shown here.</span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-4 pb-6 md:px-6">
        <table className="border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 min-w-[150px] border-b border-r border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-500 dark:border-violet-900/40 dark:bg-[#131317] dark:text-violet-300/60">Brand ↓ · Person →</th>
              {grid.people.map((p) => (
                <th key={p.id} className="sticky top-0 z-20 w-[230px] min-w-[230px] border-b border-r border-gray-200 bg-gray-50 px-3 py-2 align-top dark:border-violet-900/40 dark:bg-[#131317]">
                  <div className="flex items-center gap-2">
                    <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', p.id === NOBODY ? 'bg-gray-200 text-gray-500 dark:bg-white/10 dark:text-violet-200/60' : 'bg-violet-100 text-brand dark:bg-violet-500/20 dark:text-violet-100')}>{p.id === NOBODY ? '?' : initials(p.name)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{p.name}</p>
                      <p className="text-[11px] font-normal text-gray-500 dark:text-violet-300/55">{p.open} open{p.overdue ? <span className="font-medium text-rose-600 dark:text-rose-400"> · {p.overdue} overdue</span> : null}</p>
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.brands.map((b) => (
              <tr key={b.id}>
                <th scope="row" className="sticky left-0 z-10 border-b border-r border-gray-200 bg-white px-3 py-2 align-top dark:border-violet-900/40 dark:bg-surface-dark-2">
                  <p className="max-w-[170px] text-sm font-semibold text-gray-900 dark:text-white">{b.name}</p>
                  <p className="text-[11px] font-normal text-gray-500 dark:text-violet-300/55">{b.open} open{b.overdue ? <span className="font-medium text-rose-600 dark:text-rose-400"> · {b.overdue} overdue</span> : null}</p>
                </th>
                {grid.people.map((p) => {
                  const list = grid.cell(b.id, p.id);
                  return (
                    <td key={p.id} className={cn('border-b border-r border-gray-100 p-1.5 align-top dark:border-violet-900/25', !list.length && 'bg-gray-50/40 dark:bg-white/[0.01]')}>
                      <div className="flex flex-col gap-1.5">
                        {list.map((t) => {
                          const late = isOverdue(t, today);
                          const dueToday = !!t.dueDate && !late && dayKey(t.dueDate) === today;
                          return (
                            <button key={t.id} type="button" onClick={() => onOpen(t)} title={`${t.humanId} · ${TASK_STATUS_CONFIG[t.status].label}`}
                              className={cn('w-full rounded-lg border bg-white px-2.5 py-2 text-left transition-colors hover:border-violet-300 dark:bg-surface-dark-3 dark:hover:border-violet-500/50', late ? 'border-rose-200 dark:border-rose-500/30' : 'border-gray-200 dark:border-violet-900/40')}>
                              <p className="line-clamp-2 text-xs font-medium leading-snug text-gray-900 dark:text-white">{t.momId && <span className="mr-1 rounded bg-violet-100 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-violet-700 dark:bg-violet-500/20 dark:text-violet-200" title="From meeting minutes">MOM</span>}{t.title}</p>
                              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-violet-300/55">
                                <i className={cn('h-2 w-2 shrink-0 rounded-full', TASK_STATUS_CONFIG[t.status].dotColor)} />
                                <span className="truncate">{TASK_STATUS_CONFIG[t.status].label}</span>
                                <span className={cn('ml-auto shrink-0', late ? 'font-semibold text-rose-600 dark:text-rose-400' : dueToday ? 'font-semibold text-amber-600 dark:text-amber-400' : '')}>
                                  {t.dueDate ? (late ? `Overdue · ${shortDay(t.dueDate)}` : dueToday ? 'Due today' : shortDay(t.dueDate)) : 'No date'}
                                </span>
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
