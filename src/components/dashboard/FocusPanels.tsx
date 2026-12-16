'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CircleAlert, ListChecks, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PRIORITY_LEVELS } from '@/lib/constants';
import { TASK_STATUS_CONFIG } from '@/lib/taskStatusConfig';
import { dayKey, isOverdue } from '@/lib/taskGrid';
import { groupPending, myPending, type PendingGroup } from '@/lib/pendingTasks';
import type { Decision } from '@/lib/decisions';
import type { Task } from '@/types';
import { TaskLink } from '@/components/tasks/TaskLink';
import { useAuth } from '@/hooks/useAuth';
import { seesTeamTasks } from '@/lib/seesAll';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';

const CARD = 'rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-surface-dark-3';
const shortDay = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const prio = (p: string) => PRIORITY_LEVELS.find((l) => l.value === p);

/** The top of the Dashboard: what needs this person's decision, and their pending tasks (then the team's). */
export function FocusPanels({ userId }: { userId: string }) {
  if (!userId) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DecisionsPanel userId={userId} />
      <PendingTasksPanel userId={userId} />
    </div>
  );
}

// ── Needs your decision ──────────────────────────────────────────────────────────────────────────────

function DecisionsPanel({ userId }: { userId: string }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ['dashboard', 'decisions'],
    queryFn: async () => {
      const res = await fetch('/api/me/decisions');
      if (!res.ok) throw new Error('failed');
      return (await res.json() as { data: { items: Decision[]; total: number; missing: string[] } }).data;
    },
    staleTime: 5 * 60_000, retry: false,
  });
  const items = q.data?.items ?? [];
  const red = items.filter((i) => i.tone === 'bad').length;

  return (
    <section className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <CircleAlert className="h-4 w-4 text-rose-500" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Needs your decision</h2>
        </div>
        {items.length > 0 && <span className="text-xs text-gray-400 dark:text-violet-300/45">{red ? `${red} urgent · ` : ''}{q.data!.total} in all</span>}
      </div>

      {q.isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Reading the latest figures…</p>
      ) : q.isError ? (
        <p className="mt-4 text-sm text-gray-400">Could not read this just now. Reload the page to try again.</p>
      ) : !items.length ? (
        <p className="mt-4 text-sm text-gray-500 dark:text-violet-200/60">Nothing critical is waiting on you right now.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {items.map((d, i) => (
            <li key={i}>
              <DecisionItem d={d} open={openIdx === i} onToggle={() => setOpenIdx(openIdx === i ? null : i)} userId={userId} />
            </li>
          ))}
        </ul>
      )}
      {(q.data?.missing.length ?? 0) > 0 && <p className="mt-3 text-xs text-gray-400">Some figures could not be read just now ({q.data!.missing.join(', ')}), so this list may be incomplete.</p>}
    </section>
  );
}

/**
 * One alert. Click to read it in full here, with what to do about it, and either make it a task for yourself or
 * open the brand on My Brands (that brand opens straight away).
 */
function DecisionItem({ d, open, onToggle, userId }: { d: Decision; open: boolean; onToggle: () => void; userId: string }) {
  const openPanel = useTaskPanelStore((st) => st.openTask);
  const [made, setMade] = useState<{ id: string; humanId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function makeTask() {
    if (!d.clientId) return;
    setBusy(true);
    try {
      const due = new Date(Date.now() + 86400e3); due.setUTCHours(12, 30, 0, 0);
      const res = await fetch('/api/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: (d.action ?? d.title).replace(/\.$/, '').slice(0, 200), clientId: d.clientId, assigneeId: userId, priority: d.tone === 'bad' ? 'P1' : 'P2',
          dueDate: due.toISOString(), estimatedHours: 0, estimatedMinutes: 30,
          description: `${d.label}: ${d.title}\n\n${d.detail}${d.action ? `\n\nSuggested: ${d.action}` : ''}\n\nMade from the Dashboard alert.`,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.data?.id) throw new Error('failed');
      setMade({ id: j.data.id, humanId: j.data.humanId });
    } catch { setMade(null); alert('Could not make the task just now. Try again.'); }
    finally { setBusy(false); }
  }
  const tone = d.tone === 'bad' ? 'border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5' : 'border-amber-200 bg-amber-50/50 dark:border-amber-500/25 dark:bg-amber-500/5';
  return (
    <div className={cn('rounded-xl border transition-colors', tone, open ? 'border-violet-300 dark:border-violet-500/50' : 'hover:border-violet-300 dark:hover:border-violet-500/50')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full px-3.5 py-3 text-left">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold uppercase tracking-wide">
          <span className={d.tone === 'bad' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}>{d.label}</span>
          {d.brand && <span className="font-medium normal-case tracking-normal text-gray-500 dark:text-violet-300/60">{d.brand}</span>}
        </p>
        <p className="mt-0.5 text-sm font-medium text-gray-900 dark:text-white">{d.title}</p>
        <p className={cn('mt-0.5 text-xs text-gray-600 dark:text-violet-200/65', !open && 'line-clamp-2')}>{d.detail}</p>
        {d.action && <p className="mt-1 text-xs font-medium text-gray-800 dark:text-gray-100">→ {d.action}</p>}
      </button>
      {open && (d.clientId || d.href) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-black/5 px-3.5 py-2.5 dark:border-white/10">
          {d.clientId && (made ? (
            <button type="button" onClick={() => openPanel(made.id)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white">{made.humanId} made · open it</button>
          ) : (
            <button type="button" disabled={busy} onClick={makeTask} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-medium text-white disabled:opacity-60">{busy ? 'Making…' : 'Make it my task (due tomorrow)'}</button>
          ))}
          {d.href && <Link href={d.href} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-violet-300 dark:border-violet-900/40 dark:bg-[#131317] dark:text-violet-200">
            {d.slug ? `Open ${d.brand?.replace(/ \(.*\)$/, '') ?? 'the brand'}` : 'Open'}<ArrowRight className="h-3 w-3" />
          </Link>}
        </div>
      )}
    </div>
  );
}

// ── Pending tasks ───────────────────────────────────────────────────────────────────────────────────

type Tab = 'mine' | 'person' | 'brand';

function PendingTasksPanel({ userId }: { userId: string }) {
  const [tab, setTab] = useState<Tab>('mine');
  const q = useQuery({
    queryKey: ['dashboard', 'pending-tasks'],
    queryFn: async () => {
      const res = await fetch('/api/tasks');
      if (!res.ok) throw new Error('failed');
      return (await res.json() as { data: Task[] }).data;
    },
    staleTime: 2 * 60_000,
  });
  const today = dayKey(new Date());
  const tasks = useMemo(() => q.data ?? [], [q.data]);
  const mine = useMemo(() => myPending(tasks, userId), [tasks, userId]);
  const people = useMemo(() => groupPending(tasks, 'person', today, userId), [tasks, today, userId]);
  const brands = useMemo(() => groupPending(tasks, 'brand', today), [tasks, today]);
  const hasTeam = people.length > 0;
  const tabs: [Tab, string][] = [['mine', `Mine (${mine.length})`], ...(hasTeam ? [['person', `By person (${people.length})`], ['brand', `By brand (${brands.length})`]] as [Tab, string][] : [])];
  const lateMine = mine.filter((t) => isOverdue(t, today)).length;

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-brand" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Pending tasks</h2>
        </div>
        <div className="flex items-center rounded-lg bg-gray-100 p-0.5 dark:bg-[#131317]">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium transition-colors', tab === k ? 'bg-white text-gray-900 shadow-sm dark:bg-violet-500/15 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-violet-300/80')}>{label}</button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-400 dark:text-violet-300/45">Most urgent first: Critical, High, Medium, Low, then by due date.</p>

      {q.isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Loading tasks…</p>
      ) : tab === 'mine' ? (
        <>
          {lateMine > 0 && <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400"><AlertTriangle className="h-3.5 w-3.5" />{lateMine} of yours {lateMine === 1 ? 'is' : 'are'} overdue</p>}
          {mine.length ? <Rows tasks={mine.slice(0, 8)} today={today} /> : <p className="mt-4 text-sm text-gray-500 dark:text-violet-200/60">You have no pending tasks.</p>}
          <MoreMine shown={Math.min(8, mine.length)} total={mine.length} />
        </>
      ) : (
        <Groups groups={tab === 'person' ? people : brands} today={today} />
      )}
    </section>
  );
}

function Groups({ groups, today }: { groups: PendingGroup<Task>[]; today: string }) {
  const [open, setOpen] = useState<string | null>(groups[0]?.id ?? null);
  const { user } = useAuth();
  const board = seesTeamTasks(user) ? '/tasks/team' : '/tasks';
  return (
    <ul className="mt-3 flex max-h-[420px] flex-col gap-1.5 overflow-y-auto pr-1">
      {groups.map((g) => {
        const top = prio(g.tasks[0]?.priority ?? '');
        return (
          <li key={g.id} className="rounded-xl border border-gray-100 dark:border-violet-900/30">
            <button type="button" onClick={() => setOpen(open === g.id ? null : g.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">{g.name}</span>
              {top && g.top <= 1 && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold" style={{ color: top.color, backgroundColor: `${top.color}1A` }}>{top.label}</span>}
              {g.overdue > 0 && <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{g.overdue} overdue</span>}
              <span className="text-xs text-gray-500 dark:text-violet-300/60">{g.open} open</span>
            </button>
            {open === g.id && <div className="border-t border-gray-100 px-3 pb-2 dark:border-violet-900/30"><Rows tasks={g.tasks.slice(0, 6)} today={today} tight /><More href={board} shown={Math.min(6, g.tasks.length)} total={g.tasks.length} /></div>}
          </li>
        );
      })}
    </ul>
  );
}

function Rows({ tasks, today, tight }: { tasks: Task[]; today: string; tight?: boolean }) {
  return (
    <ul className={cn('flex flex-col', tight ? 'mt-1' : 'mt-3')}>
      {tasks.map((t) => {
        const late = isOverdue(t, today);
        const p = prio(t.priority);
        return (
          <li key={t.id} className="border-b border-gray-50 last:border-0 dark:border-violet-900/25">
            <TaskLink taskId={t.id} className="flex items-center gap-2.5 py-2 hover:opacity-80">
              <span className="w-14 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold" style={{ color: p?.color, backgroundColor: `${p?.color ?? '#6B7280'}1A` }}>{p?.label ?? t.priority}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-gray-900 dark:text-white">{t.title}</span>
                <span className="block truncate text-[11px] text-gray-400 dark:text-violet-300/45">{t.client?.name ?? t.project?.name ?? 'No brand'} · {TASK_STATUS_CONFIG[t.status].label}</span>
              </span>
              <span className={cn('shrink-0 text-[11px]', late ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-violet-300/55')}>{t.dueDate ? (late ? `Overdue · ${shortDay(t.dueDate)}` : shortDay(t.dueDate)) : 'No date'}</span>
            </TaskLink>
          </li>
        );
      })}
    </ul>
  );
}

function MoreMine({ shown, total }: { shown: number; total: number }) {
  const openList = useTaskPanelStore((st) => st.openList);
  if (total <= shown) return null;
  return <button type="button" onClick={() => openList()} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-violet-200">See all {total} of yours<ArrowRight className="h-3 w-3" /></button>;
}

function More({ href, shown, total }: { href: string; shown: number; total: number }) {
  if (total <= shown) return null;
  return <Link href={href} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-violet-200">{total - shown} more on the Task Board<ArrowRight className="h-3 w-3" /></Link>;
}
