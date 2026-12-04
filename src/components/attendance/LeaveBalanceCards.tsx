import { cn } from '@/lib/utils';
import { fiscalYearLabel, fiscalYearRangeText } from '@/lib/leavePolicy';
import type { LeaveBalanceItem } from '@/hooks/useLeaves';

// ── Skeleton ──────────────────────────────────────────────────────────────────

export function LeaveBalanceCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-4 animate-pulse">
          <div className="w-20 h-3 bg-gray-200 dark:bg-surface-dark-3 rounded mb-3" />
          <div className="w-10 h-8 bg-gray-200 dark:bg-surface-dark-3 rounded mb-2" />
          <div className="w-24 h-3 bg-gray-100 dark:bg-surface-dark-3 rounded mt-2" />
        </div>
      ))}
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function Card({ label, value, note, tone }: { label: string; value: number; note: string; tone: string }) {
  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-4 hover:border-violet-200 dark:hover:border-violet-500 transition-colors duration-150">
      <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-2">{label}</p>
      <p className={cn('text-2xl font-semibold tabular-nums', tone)}>{value}</p>
      <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1.5">{note}</p>
    </div>
  );
}

export function LeaveBalanceCards({ balance }: { balance?: LeaveBalanceItem }) {
  if (!balance) return null;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Leave available" value={balance.available} tone="text-brand"
          note={balance.available === 1 ? '1 day you can take' : `${balance.available} days you can take`} />
        <Card label="Earned this year" value={balance.earnedSoFar} tone="text-gray-900 dark:text-white"
          note={`${balance.monthlyAccrual} days every month`} />
        <Card label="Carried forward" value={balance.carriedForward} tone="text-gray-900 dark:text-white"
          note="From last year" />
        <Card label="Taken" value={balance.used} tone="text-gray-900 dark:text-white"
          note={balance.unpaid > 0 ? `${days(balance.unpaid)} unpaid` : 'Approved leave'} />
      </div>
      {balance.stage !== 'CONFIRMED' && balance.eligibilityNote && (
        <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2">{balance.eligibilityNote}</p>
      )}
      <p className="text-xs text-gray-400 dark:text-violet-300/45">
        Year {fiscalYearLabel(balance.fiscalYear)} ({fiscalYearRangeText(balance.fiscalYear)}).
        You earn {balance.monthlyAccrual} days on the 1st of every month. At the end of the year your balance is carried forward or cashed out.
        {balance.cashedOut > 0 && ` ${days(balance.cashedOut)} were cashed out.`}
      </p>
    </div>
  );
}
