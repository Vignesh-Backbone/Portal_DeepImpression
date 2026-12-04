import { Repeat } from 'lucide-react';
import { cn } from '@/lib/utils';
import { waitingLabel } from '@/lib/recurringSchedule';
import type { Task } from '@/types';

const FINISHED = ['DONE', 'CLOSED', 'VERIFIED'];

/** True when a recurring task's card should be greyed out (it is finished). */
export const recurringDone = (task: Pick<Task, 'recurringId' | 'status'>) => !!task.recurringId && FINISHED.includes(task.status);

/**
 * The repeat mark on a task made by a recurring task, plus "Not done for N days" when later days were
 * skipped because this one is still open — one card with a count, instead of a new card every day.
 */
export function RecurringMark({ task, compact = false }: { task: Pick<Task, 'recurringId' | 'status' | 'skippedDays'>; compact?: boolean }) {
  if (!task.recurringId) return null;
  const waiting = recurringDone(task) ? null : waitingLabel(task.skippedDays);
  const days = task.skippedDays ?? 0;
  return (
    <>
      <span title="Repeats — made by a recurring task" className="inline-flex items-center gap-0.5 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
        <Repeat className="h-2.5 w-2.5" />{!compact && ' Repeats'}
      </span>
      {waiting && (
        <span
          title="Not finished yet, so no new copy was made on the days since"
          className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold',
            days >= 4 ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400')}
        >
          {waiting}
        </span>
      )}
    </>
  );
}
