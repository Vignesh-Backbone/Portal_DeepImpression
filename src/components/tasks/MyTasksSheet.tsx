'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { X, Loader2, ArrowRight, AlertTriangle, CheckCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTasks } from '@/hooks/useTasks';
import { isOpen } from '@/lib/taskGrid';
import { PRIORITY_LEVELS } from '@/lib/constants';
import { TASK_STATUS_CONFIG } from '@/lib/taskStatusConfig';
import { useTaskPanelStore, type MyTasksDue } from '@/store/useTaskPanelStore';
import type { Task } from '@/types';

const TITLES: Record<string, string> = { overdue: 'My overdue tasks', this_week: 'My tasks due this week', all: 'My open tasks' };
const PRIO_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const shortDay = (iso: string | Date) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** Overdue first, then by due date (no date last), then by priority. Exported for tests. */
export function sortMyTasks(tasks: Pick<Task, 'dueDate' | 'priority'>[], now = new Date()) {
  const t = now.getTime();
  const key = (x: Pick<Task, 'dueDate' | 'priority'>) => {
    const due = x.dueDate ? new Date(x.dueDate).getTime() : Number.POSITIVE_INFINITY;
    return [due < t ? 0 : 1, due, PRIO_RANK[x.priority] ?? 9] as const;
  };
  return [...tasks].sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < 3; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  });
}

/** Slide-over list of my open tasks. Clicking a task opens its panel on top, on the same page. */
export function MyTasksSheet({ due, onClose }: { due?: MyTasksDue; onClose: () => void }) {
  const openTask = useTaskPanelStore((s) => s.openTask);
  const q = useTasks({ myTasks: true, ...(due ? { dueRange: due } : {}) });
  const tasks = useMemo(() => sortMyTasks((q.data ?? []).filter(isOpen)) as Task[], [q.data]);
  const now = new Date();
  const today = istDay(now);
  const late = tasks.filter((t) => t.dueDate && istDay(new Date(t.dueDate)) < today).length;
  const boardHref = `/tasks?mine=1${due ? `&due=${due}` : ''}`;

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/20 dark:bg-black/40" onClick={onClose} />
      <aside className="fixed bottom-0 right-0 top-0 z-30 flex w-full max-w-[440px] flex-col border-l border-gray-200 bg-white shadow-2xl dark:border-violet-900/40 dark:bg-surface-dark-2">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-violet-900/30">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">{TITLES[due ?? 'all']} <span className="text-gray-400 dark:text-violet-300/50">· {q.isLoading ? '…' : tasks.length}</span></h2>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/55">Assigned to you or shared with you. Click a task to update it or assign it to someone else.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 hover:bg-gray-100 dark:hover:bg-surface-dark-3"><X className="h-4 w-4" /></button>
        </div>

        <div className="custom-scrollbar flex-1 overflow-y-auto px-3 py-2">
          {q.isLoading ? (
            <p className="flex items-center gap-2 px-2 py-4 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Loading your tasks…</p>
          ) : q.isError ? (
            <p className="px-2 py-4 text-sm text-rose-600">Couldn&apos;t load your tasks. Try again.</p>
          ) : tasks.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-6 text-sm text-gray-500 dark:text-violet-200/60"><CheckCircle className="h-4 w-4 text-emerald-500" />Nothing open here. All caught up.</p>
          ) : (
            <>
              {late > 0 && <p className="flex items-center gap-1.5 px-2 pb-1 pt-2 text-xs font-medium text-rose-600 dark:text-rose-400"><AlertTriangle className="h-3.5 w-3.5" />{late} overdue</p>}
              <ul className="flex flex-col">
                {tasks.map((t) => {
                  const p = PRIORITY_LEVELS.find((l) => l.value === t.priority);
                  const isLate = !!t.dueDate && istDay(new Date(t.dueDate)) < today;
                  return (
                    <li key={t.id}>
                      <button type="button" onClick={() => openTask(t.id)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-white/5">
                        <span className="w-14 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold" style={{ color: p?.color, backgroundColor: `${p?.color ?? '#6B7280'}1A` }}>{p?.label ?? t.priority}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-gray-900 dark:text-white">{t.title}</span>
                          <span className="block truncate text-[11px] text-gray-400 dark:text-violet-300/45">{t.humanId} · {t.client?.name ?? t.project?.name ?? 'No brand'} · {TASK_STATUS_CONFIG[t.status]?.label ?? t.status}{t.assignee?.name ? ` · ${t.assignee.name}` : ''}</span>
                        </span>
                        <span className={cn('shrink-0 text-[11px]', isLate ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-violet-300/55')}>{t.dueDate ? (isLate ? `Overdue · ${shortDay(t.dueDate)}` : shortDay(t.dueDate)) : 'No date'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <div className="border-t border-gray-100 px-5 py-3 dark:border-violet-900/30">
          <Link href={boardHref} onClick={onClose} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-violet-200">Open these on the Task Board<ArrowRight className="h-3 w-3" /></Link>
        </div>
      </aside>
    </>
  );
}
