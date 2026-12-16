'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Award, CheckCircle2, Clock, Crown, Loader2, Medal, Trophy } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import type { DayCell, Period, PersonScore } from '@/lib/taskScore';

type Row = PersonScore & { strip: DayCell[] };
interface Scoreboard { scope: 'everyone' | 'mine'; period: Period; from: string; to: string; today: string; days: string[]; people: Row[] }

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const text = 'text-gray-900 dark:text-white';
const muted = 'text-xs text-gray-500 dark:text-violet-300/55';
const dateInput = 'h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-900 dark:border-white/10 dark:bg-white/5 dark:text-white dark:[color-scheme:dark]';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'custom', label: 'Custom' },
];

const fmtDay = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const pctText = (p: number | null) => (p === null ? '-' : `${p}%`);

function useScoreboard(period: Period, from: string, to: string) {
  return useQuery({
    queryKey: ['task-scoreboard', period, period === 'custom' ? from : '', period === 'custom' ? to : ''],
    queryFn: async (): Promise<Scoreboard> => {
      const q = new URLSearchParams({ period });
      if (period === 'custom') { if (from) q.set('from', from); if (to) q.set('to', to); }
      const r = await fetch(`/api/tasks/scoreboard?${q}`);
      if (!r.ok) throw new Error('Could not load the scoreboard');
      return ((await r.json()) as { data: Scoreboard }).data;
    },
  });
}

function Avatar({ p, size = 'size-8' }: { p: { name: string; avatarUrl: string | null }; size?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-violet-100 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-200', size)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.avatarUrl ? <img src={p.avatarUrl} alt="" className="size-full object-cover" /> : getInitials(p.name)}
    </span>
  );
}

function Bar({ value }: { value: number | null }) {
  const v = value ?? 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
      <div className={cn('h-full rounded-full', v >= 80 ? 'bg-green-500' : v >= 50 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${value === null ? 0 : Math.max(v, 3)}%` }} />
    </div>
  );
}

/** The last 14 days: one square per day, coloured by how much of what was due that day is done. */
function Strip({ cells, today }: { cells: DayCell[]; today: string }) {
  return (
    <div className="flex gap-0.5">
      {cells.map((c) => (
        <span
          key={c.day}
          title={`${fmtDay(c.day)}: ${c.due ? `${c.done} of ${c.due} due done${c.day === today ? ' so far' : ` (${c.pct}%)`}` : 'nothing due'}${c.completed ? `, ${c.completed} finished that day` : ''}`}
          className={cn(
            'size-3.5 rounded-[3px]',
            c.pct === null ? (c.completed ? 'bg-violet-200 dark:bg-violet-500/30' : 'bg-gray-100 dark:bg-white/10')
              : c.pct >= 100 ? 'bg-green-500' : c.day === today ? 'bg-gray-100 ring-1 ring-inset ring-violet-400 dark:bg-white/10' : c.pct >= 50 ? 'bg-amber-400' : 'bg-red-500',
          )}
        />
      ))}
    </div>
  );
}

function Stat({ label, value, sub, icon: Icon }: { label: string; value: string | number; sub?: string; icon: typeof Trophy }) {
  return (
    <div className={card}>
      <div className="flex items-center gap-2"><Icon className="size-4 text-violet-500" /><span className={muted}>{label}</span></div>
      <div className={cn('mt-1 text-2xl font-semibold', text)}>{value}</div>
      {sub && <div className={muted}>{sub}</div>}
    </div>
  );
}

function Highlight({ title, icon: Icon, p, line }: { title: string; icon: typeof Trophy; p: Row | undefined; line: string }) {
  return (
    <div className={card}>
      <div className="flex items-center gap-2"><Icon className="size-4 text-amber-500" /><span className={muted}>{title}</span></div>
      {p ? (
        <div className="mt-2 flex items-center gap-3">
          <Avatar p={p} size="size-10" />
          <div className="min-w-0">
            <div className={cn('truncate text-sm font-semibold', text)}>{p.name}</div>
            <div className={muted}>{line}</div>
          </div>
        </div>
      ) : <div className={cn('mt-2', muted)}>Nobody yet</div>}
    </div>
  );
}

const RANK_ICON = [Crown, Medal, Award];
const RANK_TONE = ['text-amber-500', 'text-gray-400', 'text-orange-500'];

function MyView({ me, days, today }: { me: Row; days: string[]; today: string }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={CheckCircle2} label="Due done" value={pctText(me.completionPct)} sub={`${me.dueDone} of ${me.due} due`} />
        <Stat icon={Trophy} label="Finished" value={me.completed} sub={`${me.onTime} on time, ${me.late} late`} />
        <Stat icon={Clock} label="On time" value={pctText(me.onTimePct)} sub={me.avgDaysToClose === null ? 'No finished tasks yet' : `${me.avgDaysToClose} days to close on average`} />
        <Stat icon={Clock} label="Overdue now" value={me.overdueOpen} sub="Open and past the due date" />
      </div>
      <div className={card}>
        <div className={cn('mb-2 text-sm font-medium', text)}>Your last 14 days</div>
        <div className="grid grid-cols-7 gap-2 sm:grid-cols-14">
          {me.strip.map((c) => (
            <div key={c.day} className="flex flex-col items-center gap-1">
              <span className={muted}>{fmtDay(c.day)}</span>
              <span className={cn('text-sm font-semibold', c.pct === null ? 'text-gray-400 dark:text-violet-300/40' : c.pct >= 100 ? 'text-green-600 dark:text-green-400' : c.day === today ? 'text-violet-600 dark:text-violet-300' : c.pct >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400')}>{pctText(c.pct)}</span>
              <span className={muted}>{c.due ? `${c.done}/${c.due}` : ''}</span>
            </div>
          ))}
        </div>
        <p className={cn('mt-3', muted)}>{days.length} days. Percent = share of the tasks due that day that are done.</p>
      </div>
    </div>
  );
}

function TeamView({ data }: { data: Scoreboard }) {
  const people = data.people;
  const active = people.filter((p) => p.due || p.completed || p.overdueOpen);
  const idle = people.length - active.length;
  const [showIdle, setShowIdle] = useState(false);
  const shown = showIdle ? people : active;
  const mostResolved = [...people].sort((a, b) => b.completed - a.completed)[0];
  const bestRate = [...people].filter((p) => p.onTime + p.late >= 3).sort((a, b) => (b.onTimePct ?? 0) - (a.onTimePct ?? 0) || b.onTime - a.onTime)[0];
  const totals = people.reduce((s, p) => ({ due: s.due + p.due, dueDone: s.dueDone + p.dueDone, completed: s.completed + p.completed, overdue: s.overdue + p.overdueOpen }), { due: 0, dueDone: 0, completed: 0, overdue: 0 });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Highlight title="Leading" icon={Crown} p={people[0]?.leading ? people[0] : undefined} line={people[0] ? `${people[0].onTime} finished on time` : ''} />
        <Highlight title="Resolved the most" icon={Trophy} p={mostResolved?.completed ? mostResolved : undefined} line={mostResolved ? `${mostResolved.completed} tasks finished` : ''} />
        <Highlight title="Best on-time rate (3+ finished)" icon={Clock} p={bestRate} line={bestRate ? `${bestRate.onTimePct}% on time, ${bestRate.onTime} of ${bestRate.onTime + bestRate.late}` : ''} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={CheckCircle2} label="Team due done" value={pctText(totals.due ? Math.round((totals.dueDone / totals.due) * 100) : null)} sub={`${totals.dueDone} of ${totals.due} due`} />
        <Stat icon={Trophy} label="Finished" value={totals.completed} sub="Counted once per person on the task" />
        <Stat icon={Clock} label="Overdue now" value={totals.overdue} sub="Open, past the due date" />
        <Stat icon={Medal} label="People" value={active.length} sub={idle ? `${idle} with nothing due or done` : 'Everyone has work counted'} />
      </div>

      <div className={cn(card, 'overflow-x-auto p-0')}>
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left dark:border-white/10">
              {['#', 'Person', 'Due done', 'Finished', 'On time', 'Overdue now', 'Avg days to close', 'Last 14 days'].map((h) => (
                <th key={h} className={cn('px-3 py-2 font-medium', muted)}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const Icon = p.leading ? RANK_ICON[p.rank - 1] : null;
              return (
                <tr key={p.id} className={cn('border-b border-gray-100 last:border-0 dark:border-white/5', p.leading && 'bg-amber-50/60 dark:bg-amber-400/5')}>
                  <td className="px-3 py-2">
                    <span className={cn('flex items-center gap-1 font-semibold', text)}>
                      {Icon && <Icon className={cn('size-4', RANK_TONE[p.rank - 1])} />}{p.rank || '-'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Avatar p={p} />
                      <span className={cn('font-medium', text)}>{p.name}</span>
                      {p.leading && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">Leading</span>}
                    </div>
                  </td>
                  <td className="w-40 px-3 py-2">
                    <div className="flex items-center justify-between"><span className={cn('font-medium', text)}>{pctText(p.completionPct)}</span><span className={muted}>{p.dueDone}/{p.due}</span></div>
                    <Bar value={p.completionPct} />
                  </td>
                  <td className={cn('px-3 py-2 font-medium', text)}>{p.completed}</td>
                  <td className="px-3 py-2">
                    <span className={cn('font-medium', text)}>{p.onTime}</span>
                    <span className={cn('ml-1', muted)}>{p.onTime + p.late ? `(${p.onTimePct}%)` : ''}</span>
                  </td>
                  <td className={cn('px-3 py-2 font-medium', p.overdueOpen ? 'text-red-600 dark:text-red-400' : text)}>{p.overdueOpen}</td>
                  <td className={cn('px-3 py-2', text)}>{p.avgDaysToClose ?? '-'}</td>
                  <td className="px-3 py-2"><Strip cells={p.strip} today={data.today} /></td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={8} className={cn('px-3 py-6 text-center', muted)}>Nothing due or finished in this period.</td></tr>}
          </tbody>
        </table>
      </div>
      {idle > 0 && (
        <button onClick={() => setShowIdle((v) => !v)} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-300">
          {showIdle ? 'Hide' : 'Show'} {idle} {idle === 1 ? 'person' : 'people'} with nothing due or done
        </button>
      )}
      <p className={muted}>
        Ranked by tasks finished on time (on or before the due day), then on-time rate, then tasks finished. Leading = top 3.
        A shared task counts for everyone on it. Strip colours: green all due work done, amber half or more, red less than half, grey nothing due, outlined today (still going).
      </p>
    </div>
  );
}

export default function TaskScoreboardPage() {
  const [period, setPeriod] = useState<Period>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, isLoading, isError } = useScoreboard(period, from, to);
  const me = data?.scope === 'mine' ? data.people[0] : undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/tasks" className={cn('mb-1 inline-flex items-center gap-1 hover:underline', muted)}><ArrowLeft className="size-3" /> Task Board</Link>
          <h1 className={cn('flex items-center gap-2 text-xl font-semibold', text)}><Trophy className="size-5 text-amber-500" /> Task scoreboard</h1>
          <p className={muted}>
            {data ? (data.from === data.to ? fmtDay(data.from) : `${fmtDay(data.from)} to ${fmtDay(data.to)}`) : ''}
            {data?.scope === 'mine' ? ' · your own numbers' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-gray-200 p-0.5 dark:border-white/10">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={cn('rounded-md px-3 py-1 text-sm', period === p.key ? 'bg-violet-600 text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-violet-200/70 dark:hover:bg-white/10')}
              >{p.label}</button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="flex items-center gap-1">
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={dateInput} aria-label="From" />
              <span className={muted}>to</span>
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={dateInput} aria-label="To" />
            </div>
          )}
        </div>
      </div>

      {isLoading && <div className="flex justify-center py-16"><Loader2 className="size-6 animate-spin text-violet-500" /></div>}
      {isError && <div className={cn(card, 'text-sm text-red-600 dark:text-red-400')}>Could not load the scoreboard. Try again in a moment.</div>}
      {data && (me ? <MyView me={me} days={data.days} today={data.today} /> : <TeamView data={data} />)}
    </div>
  );
}
