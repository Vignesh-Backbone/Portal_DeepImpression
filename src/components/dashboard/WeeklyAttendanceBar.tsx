'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { cn, formatTime } from '@/lib/utils';
import { getISTDateString } from '@/lib/attendance';
import type { DayStatus } from '@/lib/timeline';
import type { WeekDay } from '@/app/api/attendance/week/route';

const GREY = 'bg-gray-100 dark:bg-surface-dark-3 text-gray-500 dark:text-violet-300/55 border border-gray-200 dark:border-white/10';
const GREEN = 'bg-status-present/10 text-status-present border border-status-present/20';
const WFH = 'bg-status-wfh/10 text-status-wfh border border-status-wfh/20';
const LEAVE = 'bg-status-leave/10 text-status-leave border border-status-leave/20';

const PILL: Record<DayStatus, [string, string]> = {
  PRESENT: ['Present', GREEN], ACTIVE: ['Present', GREEN], SHORT: ['Short day', WFH], HALF_DAY: ['Half day', WFH],
  WFH: ['WFH', WFH], WFH_PLANNED: ['WFH', WFH], WFH_PENDING: ['WFH asked', GREY],
  LEAVE: ['On leave', LEAVE], LEAVE_PENDING: ['Leave asked', GREY],
  ANYWHERE: ['Anywhere', 'bg-brand/10 text-brand border border-brand/20'],
  HOLIDAY: ['Holiday', 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'],
  ABSENT: ['Absent', 'bg-status-absent/10 text-status-absent border border-status-absent/20'],
  OFF: ['Off', GREY], UPCOMING: ['—', GREY], NOT_IN: ['Not in yet', GREY],
};

export function WeeklyAttendanceBarSkeleton() {
  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-2xl border border-black/10 dark:border-white/10 p-5 animate-pulse">
      <div className="w-40 h-4 bg-gray-200 dark:bg-surface-dark-3 rounded mb-5" />
      <div className="grid grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <div className="w-8 h-3 bg-gray-100 dark:bg-surface-dark-3 rounded" />
            <div className="w-full h-10 bg-gray-100 dark:bg-surface-dark-3 rounded-lg" />
            <div className="w-12 h-3 bg-gray-100 dark:bg-surface-dark-3 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The signed-in person's own Monday to Saturday, from their real attendance. */
export function WeeklyAttendanceBar() {
  const { data: days } = useQuery({
    queryKey: ['attendance', 'week'],
    queryFn: async (): Promise<WeekDay[]> => {
      const res = await fetch('/api/attendance/week');
      if (!res.ok) throw new Error('Failed to fetch this week');
      return ((await res.json()) as { data: WeekDay[] }).data;
    },
    staleTime: 60_000,
  });
  if (!days) return <WeeklyAttendanceBarSkeleton />;
  const todayKey = getISTDateString();

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-2xl border border-black/10 dark:border-white/10 p-5 hover:border-violet-300 dark:hover:border-violet-500 transition-colors duration-150">
      <div className="mb-5 flex items-center justify-between">
        <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider">This Week</p>
        <Link href="/attendance" className="text-xs font-medium text-brand hover:underline">My time →</Link>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {days.map((d) => {
          const today = d.dateKey === todayKey;
          const date = new Date(`${d.dateKey}T12:00:00Z`);
          const [label, pill] = d.status ? PILL[d.status] : ['—', GREY];
          return (
            <div key={d.dateKey} className={cn('flex flex-col items-center gap-1.5 p-2 rounded-lg transition-colors duration-150', today && 'ring-2 ring-brand ring-offset-1 dark:ring-offset-surface-dark-3 bg-brand/5 dark:bg-brand/10')}>
              <span className={cn('text-xs font-medium uppercase tracking-wider', today ? 'text-brand' : 'text-gray-400 dark:text-violet-300/45')}>{date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</span>
              <span className={cn('text-sm font-semibold', today ? 'text-brand' : 'text-gray-700 dark:text-violet-200/70')}>{date.getUTCDate()}</span>
              <span className={cn('text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap', pill)}>{label}</span>
              {d.firstIn && <span className="text-[11px] text-gray-400 dark:text-violet-300/45 tabular-nums">{formatTime(d.firstIn)}</span>}
              {d.lastOut && <span className="text-[11px] text-gray-400 dark:text-violet-300/45 tabular-nums">{formatTime(d.lastOut)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
