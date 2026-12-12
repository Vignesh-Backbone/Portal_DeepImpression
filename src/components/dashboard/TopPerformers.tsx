'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, Clock, Crown, IndianRupee, Target, Timer } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/utils';
import { inr, type Board, type Entry } from '@/lib/topPerformers';

type Period = 'week' | 'lastWeek' | 'month' | 'lastMonth';
interface Mine { rank: number; of: number; value: number; detail: string }
interface Data {
  period: Period; from: string; to: string;
  team: { planPct: number | null; due: number; dueDone: number; onTimePct: number | null; completed: number; hours: number; valueInr: number; wins: number; momDone: number };
  boards: Record<Board, Entry[]>; me: Record<Board, Mine | null>; ranked: boolean;
}

const PERIODS: { id: Period; label: string }[] = [
  { id: 'week', label: 'This week' }, { id: 'lastWeek', label: 'Last week' }, { id: 'month', label: 'This month' }, { id: 'lastMonth', label: 'Last month' },
];
const BOARDS: { id: Exclude<Board, 'star'>; title: string; hint: string; icon: typeof Target; fmt: (v: number) => string }[] = [
  { id: 'plan',   title: 'Plan vs achieved', hint: 'Share of tasks due in the period that are done (3 or more due)', icon: Target, fmt: (v) => `${v}%` },
  { id: 'onTime', title: 'On-time finishers', hint: 'Finished by the due date (3 or more finished)', icon: Timer, fmt: (v) => `${v}%` },
  { id: 'value',  title: 'Value for brands', hint: 'Approved money saved and extra sales, from Work for the brand', icon: IndianRupee, fmt: (v) => inr(v) },
  { id: 'hours',  title: 'Hours logged', hint: 'Worked time from clock-ins', icon: Clock, fmt: (v) => `${Math.floor(v / 60)}h` },
];
const MEDAL = ['bg-amber-400 text-amber-950', 'bg-gray-300 text-gray-800', 'bg-orange-300 text-orange-950'];
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

function Face({ e, size = 'h-8 w-8' }: { e: Pick<Entry, 'name' | 'avatarUrl'>; size?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return e.avatarUrl ? <img src={e.avatarUrl} alt="" className={cn(size, 'shrink-0 rounded-full object-cover')} />
    : <span className={cn(size, 'flex shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-brand')}>{initials(e.name)}</span>;
}

function Rank({ r }: { r: number }) {
  return <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', MEDAL[r - 1] ?? 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300')}>{r}</span>;
}

function MyPlace({ m, fmt }: { m: Mine | null; fmt: (v: number) => string }) {
  return <p className="mt-auto border-t border-gray-100 pt-2 text-xs text-gray-500 dark:border-white/10 dark:text-violet-300/60">
    {m ? <>You: <span className="font-medium text-gray-800 dark:text-white">#{m.rank}</span> of {m.of} · {fmt(m.value)}</> : 'You are not on this board yet.'}
  </p>;
}

/** On everyone's dashboard: the best of the week or month on five boards, what the team got done, and your own place. */
export function TopPerformers() {
  const [period, setPeriod] = useState<Period>('week');
  const { data, isLoading } = useQuery({
    queryKey: ['top-performers', period],
    queryFn: async (): Promise<Data | null> => { const r = await fetch(`/api/dashboard/top-performers?period=${period}`); return r.ok ? (await r.json()).data : null; },
    staleTime: 5 * 60_000,
  });
  const star = data?.boards.star ?? [];
  const t = data?.team;

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Award className="h-5 w-5 text-brand" />
        <div className="min-w-[200px] flex-1">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Top performers</h2>
          <p className="text-xs text-gray-500 dark:text-violet-300/60">Who is leading on plan, on time, value for brands and hours. Updated through the day.</p>
        </div>
        <div className="flex rounded-lg bg-gray-100 p-0.5 dark:bg-white/5">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPeriod(p.id)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium', period === p.id ? 'bg-white text-gray-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-violet-300/60')}>{p.label}</button>
          ))}
        </div>
      </div>

      {isLoading || !data ? <p className="mt-4 text-sm text-gray-500">{isLoading ? 'Loading…' : 'Could not load the boards just now.'}</p> : (
        <>
          {/* the team's results */}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {([
              ['Plan achieved', t!.planPct === null ? '–' : `${t!.planPct}%`, `${t!.dueDone} of ${t!.due} tasks`],
              ['On time', t!.onTimePct === null ? '–' : `${t!.onTimePct}%`, `${t!.completed} finished`],
              ['Value for brands', inr(t!.valueInr), `${t!.wins} approved win${t!.wins === 1 ? '' : 's'}`],
              ['Meeting actions done', String(t!.momDone), 'from MOMs'],
              ['Hours logged', `${t!.hours}h`, 'clock-ins'],
              ['Tasks finished', String(t!.completed), `${data.from.slice(5)} to ${data.to.slice(5)}`],
            ] as [string, string, string][]).map(([l, v, s]) => (
              <div key={l} className="rounded-xl bg-gray-50 px-3 py-2 dark:bg-white/5">
                <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-violet-300/60">{l}</p>
                <p className="text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{v}</p>
                <p className="text-[11px] text-gray-500 dark:text-violet-300/60">{s}</p>
              </div>
            ))}
          </div>

          {/* star of the period */}
          <div className="mt-4 rounded-xl bg-gradient-to-r from-[#1E1850] via-[#2B246D] to-[#4B3FB5] p-4 text-white">
            <div className="flex items-center gap-2"><Crown className="h-4 w-4 text-amber-300" /><p className="text-sm font-semibold">Star of the {period.toLowerCase().includes('week') ? 'week' : 'month'}</p>
              <p className="ml-auto text-[11px] text-indigo-200">Points out of 100: plan 35 · on time 25 · brand value 20 · meeting actions 10 · hours 10</p></div>
            {star.length ? (
              <div className="mt-3 flex flex-wrap gap-3">
                {star.slice(0, 3).map((e) => (
                  <div key={e.id} className={cn('flex min-w-[200px] flex-1 items-center gap-3 rounded-lg bg-white/10 p-3', e.rank === 1 && 'ring-1 ring-amber-300/70')}>
                    <Rank r={e.rank} /><Face e={e} size="h-10 w-10" />
                    <div className="min-w-0"><p className="truncate text-sm font-semibold">{e.name}</p><p className="truncate text-[11px] text-indigo-100/80">{e.detail}</p></div>
                    <span className="ml-auto text-xl font-bold tabular-nums">{e.value}</span>
                  </div>
                ))}
              </div>
            ) : <p className="mt-2 text-sm text-indigo-100/80">Nobody has points yet for this period.</p>}
            {data.ranked && <p className="mt-2 text-xs text-indigo-100/80">{data.me.star ? `You: #${data.me.star.rank} of ${data.me.star.of} with ${data.me.star.value} points.` : 'Finish planned tasks on time to get on the board.'}</p>}
          </div>

          {/* the four boards */}
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {BOARDS.map((b) => (
              <div key={b.id} className="flex flex-col gap-2 rounded-xl border border-gray-100 p-3 dark:border-white/10">
                <div className="flex items-center gap-2" title={b.hint}><b.icon className="h-4 w-4 text-brand" /><p className="text-sm font-semibold text-gray-900 dark:text-white">{b.title}</p></div>
                {data.boards[b.id].length ? (
                  <ul className="flex flex-col gap-2">
                    {data.boards[b.id].map((e) => (
                      <li key={e.id} className="flex items-center gap-2" title={e.detail}>
                        <Rank r={e.rank} /><Face e={e} size="h-7 w-7" />
                        <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-violet-100/85">{e.name}</span>
                        <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{b.fmt(e.value)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-gray-500 dark:text-violet-300/60">No one qualifies yet.</p>}
                {data.ranked && <MyPlace m={data.me[b.id]} fmt={b.fmt} />}
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
