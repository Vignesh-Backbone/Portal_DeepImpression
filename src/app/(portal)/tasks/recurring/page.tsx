'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Pause, Pencil, Play, Plus, Repeat, Trash2, X } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import { WEEKDAY_NAMES, istDayKey, waitingLabel, shortDay } from '@/lib/recurringSchedule';
import { useClients } from '@/hooks/useClients';
import { useProjects } from '@/hooks/useProjects';
import { useEmployeeList } from '@/hooks/useTasks';
import { useDeleteRecurring, useRecurringList, useSaveRecurring, type RecurringItem } from '@/hooks/useRecurring';
import type { RecurringInput } from '@/lib/recurringSchema';
import { TaskLink } from '@/components/tasks/TaskLink';

type Form = {
  title: string; description: string; clientId: string; projectId: string; assigneeId: string;
  priority: 'P0' | 'P1' | 'P2' | 'P3'; team: '' | 'MARKETING' | 'DESIGN' | 'DEV' | 'KEY_ACCOUNTS' | 'OPS' | 'WAREHOUSE' | 'ADS';
  hours: string; minutes: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY'; weekdays: number[]; dayOfMonth: string;
  startDate: string; endDate: string; skipIfOpen: boolean;
};

const blank = (): Form => ({
  title: '', description: '', clientId: '', projectId: '', assigneeId: '', priority: 'P2', team: '',
  hours: '0', minutes: '30', frequency: 'DAILY', weekdays: [1], dayOfMonth: '1',
  startDate: istDayKey(), endDate: '', skipIfOpen: true,
});

const fromItem = (t: RecurringItem): Form => ({
  title: t.title, description: t.description ?? '', clientId: t.clientId, projectId: t.projectId ?? '', assigneeId: t.assigneeId ?? '',
  priority: t.priority, team: t.team ?? '', hours: String(Math.floor(t.estimatedMinutes / 60)), minutes: String(t.estimatedMinutes % 60),
  frequency: t.frequency, weekdays: t.weekdays.length ? t.weekdays : [1], dayOfMonth: String(t.dayOfMonth ?? 1),
  startDate: t.startDate, endDate: t.endDate ?? '', skipIfOpen: t.skipIfOpen,
});

const toInput = (f: Form): Partial<RecurringInput> => ({
  title: f.title.trim(), description: f.description.trim() || null, clientId: f.clientId, projectId: f.projectId || null,
  assigneeId: f.assigneeId || null, priority: f.priority, team: f.team || null,
  estimatedMinutes: (Number(f.hours) || 0) * 60 + (Number(f.minutes) || 0),
  frequency: f.frequency, weekdays: f.weekdays, dayOfMonth: f.frequency === 'MONTHLY' ? Number(f.dayOfMonth) || 1 : null,
  startDate: f.startDate, endDate: f.endDate || null, skipIfOpen: f.skipIfOpen,
});

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white';
const label = 'mb-1 block text-xs font-medium text-gray-600 dark:text-violet-300/70';

function RecurringForm({ initial, id, onDone }: { initial: Form; id?: string; onDone: () => void }) {
  const [f, setF] = useState<Form>(initial);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const clients = useClients();
  const projects = useProjects(f.clientId || undefined);
  const people = useEmployeeList();
  const save = useSaveRecurring();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return setErr('Give it a title.');
    if (!f.clientId) return setErr('Choose a client.');
    const mins = (Number(f.hours) || 0) * 60 + (Number(f.minutes) || 0);
    if (mins < 5) return setErr('The estimate must be at least 5 minutes.');
    if (f.frequency === 'WEEKLY' && f.weekdays.length === 0) return setErr('Choose at least one weekday.');
    setErr(null);
    save.mutate({ id, input: toInput(f) }, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={label} htmlFor="r-title">What needs doing</label>
        <input id="r-title" className={input} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Share yesterday's lead details" maxLength={200} />
        <p className="mt-1 text-[11px] text-gray-400">Each day's task gets the date added, like “— 10 Nov”.</p>
      </div>
      <div>
        <label className={label} htmlFor="r-desc">Notes (optional)</label>
        <textarea id="r-desc" className={cn(input, 'h-20 py-2')} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="r-client">Client</label>
          <select id="r-client" className={input} value={f.clientId} onChange={(e) => { set('clientId', e.target.value); set('projectId', ''); }}>
            <option value="">Choose…</option>
            {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="r-project">Project (optional)</label>
          <select id="r-project" className={input} value={f.projectId} onChange={(e) => set('projectId', e.target.value)} disabled={!f.clientId}>
            <option value="">None</option>
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="r-assignee">Assign to</label>
          <select id="r-assignee" className={input} value={f.assigneeId} onChange={(e) => set('assigneeId', e.target.value)}>
            <option value="">Nobody yet</option>
            {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label} htmlFor="r-priority">Priority</label>
            <select id="r-priority" className={input} value={f.priority} onChange={(e) => set('priority', e.target.value as Form['priority'])}>
              <option value="P0">Urgent</option><option value="P1">High</option><option value="P2">Normal</option><option value="P3">Low</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="r-team">Team</label>
            <select id="r-team" className={input} value={f.team} onChange={(e) => set('team', e.target.value as Form['team'])}>
              <option value="">Any</option><option value="DESIGN">Design</option><option value="KEY_ACCOUNTS">Key Accounts</option><option value="OPS">Ops</option><option value="WAREHOUSE">Warehouse</option><option value="ADS">Ads</option>
            </select>
          </div>
        </div>
      </div>

      <div>
        <span className={label}>Time it takes</span>
        <div className="flex items-center gap-2">
          <input aria-label="Hours" type="number" min={0} max={24} className={cn(input, 'w-20')} value={f.hours} onChange={(e) => set('hours', e.target.value)} /><span className="text-sm text-gray-500">h</span>
          <input aria-label="Minutes" type="number" min={0} max={59} step={5} className={cn(input, 'w-20')} value={f.minutes} onChange={(e) => set('minutes', e.target.value)} /><span className="text-sm text-gray-500">min</span>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 p-3 dark:border-violet-900/40">
        <span className={label}>How often</span>
        <div className="flex gap-1 rounded-lg bg-gray-100 p-0.5 dark:bg-surface-dark-2">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((v) => (
            <button key={v} type="button" onClick={() => set('frequency', v)} className={cn('flex-1 rounded-md py-1.5 text-xs font-semibold', f.frequency === v ? 'bg-white text-gray-900 shadow-sm dark:bg-violet-500/20 dark:text-white' : 'text-gray-500')}>
              {v === 'DAILY' ? 'Every working day' : v === 'WEEKLY' ? 'Some weekdays' : 'Monthly'}
            </button>
          ))}
        </div>
        {f.frequency === 'DAILY' && <p className="mt-2 text-xs text-gray-500">Monday to Saturday. Never on Sundays or company holidays.</p>}
        {f.frequency === 'WEEKLY' && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {WEEKDAY_NAMES.map((n, i) => (
              <button key={n} type="button" aria-pressed={f.weekdays.includes(i)}
                onClick={() => set('weekdays', f.weekdays.includes(i) ? f.weekdays.filter((x) => x !== i) : [...f.weekdays, i].sort())}
                className={cn('size-10 rounded-full border text-xs font-semibold', f.weekdays.includes(i) ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-600 dark:border-violet-900/40 dark:text-violet-200')}>
                {n}
              </button>
            ))}
          </div>
        )}
        {f.frequency === 'MONTHLY' && (
          <div className="mt-2 flex items-center gap-2 text-sm text-gray-600 dark:text-violet-200">
            On day <input aria-label="Day of the month" type="number" min={1} max={31} className={cn(input, 'w-20')} value={f.dayOfMonth} onChange={(e) => set('dayOfMonth', e.target.value)} /> of each month
            <span className="text-xs text-gray-400">(moves to the next working day if it lands on a Sunday or holiday)</span>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div><label className={label} htmlFor="r-start">Starts</label><input id="r-start" type="date" className={input} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></div>
          <div><label className={label} htmlFor="r-end">Ends (optional)</label><input id="r-end" type="date" className={input} value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} /></div>
        </div>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3 dark:border-violet-900/40">
        <input type="checkbox" className="mt-0.5 size-4 accent-[#2B246D]" checked={f.skipIfOpen} onChange={(e) => set('skipIfOpen', e.target.checked)} />
        <span>
          <span className="block text-sm font-medium text-gray-900 dark:text-white">One card at a time (recommended)</span>
          <span className="block text-xs text-gray-500">If the last one isn&apos;t finished, no new copy is made. The card shows “Not done for 3 days” instead of piling up.</span>
        </span>
      </label>

      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{err}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 dark:border-violet-900/40 dark:text-violet-200">Cancel</button>
        <button disabled={save.isPending} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60">
          {save.isPending && <Loader2 className="size-4 animate-spin" />}{id ? 'Save changes' : 'Set it up'}
        </button>
      </div>
    </form>
  );
}

function Row({ t, onEdit }: { t: RecurringItem; onEdit: () => void }) {
  const save = useSaveRecurring();
  const del = useDeleteRecurring();
  const [confirm, setConfirm] = useState(false);
  const waiting = t.openTask ? waitingLabel(t.openTask.skippedDays) : null;

  return (
    <div className={cn('rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-surface-dark-3', !t.active && 'opacity-70')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-gray-900 dark:text-white">{t.title}</p>
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', t.active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-gray-100 text-gray-500 dark:bg-white/10')}>{t.active ? 'Active' : 'Paused'}</span>
          </div>
          <p className="mt-0.5 text-sm text-gray-500">{t.schedule}{t.endDate ? ` · until ${shortDay(t.endDate)}` : ''} · {t.client?.name ?? '—'}{t.project ? ` · ${t.project.name}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          {t.assignee && (
            <span className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-violet-200">
              <span className="flex size-6 items-center justify-center overflow-hidden rounded-full bg-violet-100 text-[10px] font-semibold text-violet-700 dark:text-violet-300">{t.assignee.avatarUrl ? <img src={t.assignee.avatarUrl} alt="" className="size-full object-cover" /> : getInitials(t.assignee.name)}</span>
              {t.assignee.name.split(' ')[0]}
            </span>
          )}
          {t.canEdit && (
            <>
              <button onClick={() => save.mutate({ id: t.id, input: { active: !t.active } })} title={t.active ? 'Pause' : 'Resume'} className="rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:text-gray-900 dark:border-violet-900/40 dark:hover:text-white">{t.active ? <Pause className="size-4" /> : <Play className="size-4" />}</button>
              <button onClick={onEdit} title="Edit" className="rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:text-gray-900 dark:border-violet-900/40 dark:hover:text-white"><Pencil className="size-4" /></button>
              <button onClick={() => setConfirm(true)} title="Delete" className="rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:text-red-600 dark:border-violet-900/40"><Trash2 className="size-4" /></button>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {t.openTask ? (
          <TaskLink taskId={t.openTask.id} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-50 px-2.5 py-1 text-gray-700 hover:bg-gray-100 dark:bg-white/5 dark:text-gray-100">
            <span className="font-mono text-gray-400">{t.openTask.humanId}</span> open now
          </TaskLink>
        ) : <span className="text-gray-400">Nothing open right now</span>}
        {waiting && <span className={cn('rounded px-1.5 py-0.5 font-semibold', (t.openTask?.skippedDays ?? 0) >= 4 ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400')}>{waiting}</span>}
        {t.recent.length > 0 && (
          <span className="ml-auto flex items-center gap-1" aria-label="Last few days">
            {[...t.recent].reverse().map((r) => (
              <span key={r.day} title={`${shortDay(r.day)}: ${r.taskId ? 'task made' : `skipped — ${r.skipped ?? ''}`}`} className={cn('size-2.5 rounded-full', r.taskId ? 'bg-emerald-500' : 'bg-amber-400')} />
            ))}
          </span>
        )}
      </div>

      {confirm && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">
          <span>Stop and remove “{t.title}”? Tasks it already made stay on the board.</span>
          <span className="flex gap-2">
            <button onClick={() => setConfirm(false)} className="rounded-lg px-3 py-1 font-medium">Keep</button>
            <button onClick={() => del.mutate(t.id)} disabled={del.isPending} className="rounded-lg bg-red-600 px-3 py-1 font-semibold text-white">Remove</button>
          </span>
        </div>
      )}
    </div>
  );
}

/** Task Board → Recurring: tasks that make themselves on a schedule. */
export default function RecurringTasksPage() {
  const { data, isLoading, isError } = useRecurringList();
  const [editing, setEditing] = useState<{ id?: string; form: Form } | null>(null);

  return (
    <div className="mx-auto max-w-4xl pb-10">
      <Link href="/tasks" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:text-violet-300/55 dark:hover:text-white"><ArrowLeft className="size-4" /> Task Board</Link>

      <div className="relative mb-5 overflow-hidden rounded-2xl border border-black/10 bg-gradient-to-br from-violet-50 via-white to-white p-6 dark:border-white/10 dark:from-[#1a1230] dark:via-surface-dark-3 dark:to-surface-dark-3">
        <div aria-hidden className="pointer-events-none absolute inset-0 text-zinc-900 opacity-[0.07] [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_26px,currentColor_26px_27px)] dark:text-white" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand"><Repeat className="size-4" /> Recurring tasks</p>
            <h1 className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white">Tasks that make themselves</h1>
            <p className="mt-1 max-w-xl text-sm text-gray-500">Set it once and it lands on the board on its days, marked with ↻. If it isn&apos;t done, the same card stays and says “Not done for N days” — no pile of copies. Once done it greys out.</p>
          </div>
          <button onClick={() => setEditing({ form: blank() })} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-hover"><Plus className="size-4" /> New recurring task</button>
        </div>
      </div>

      {editing && (
        <div className="mb-5 rounded-2xl border border-brand/30 bg-white p-5 dark:bg-surface-dark-3">
          <div className="mb-4 flex items-center justify-between">
            <p className="font-semibold text-gray-900 dark:text-white">{editing.id ? 'Edit recurring task' : 'New recurring task'}</p>
            <button onClick={() => setEditing(null)} aria-label="Close" className="rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"><X className="size-4" /></button>
          </div>
          <RecurringForm key={editing.id ?? 'new'} id={editing.id} initial={editing.form} onDone={() => setEditing(null)} />
        </div>
      )}

      {isLoading ? <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />)}</div>
        : isError ? <p className="text-sm text-red-600">Could not load recurring tasks.</p>
        : !data?.length ? (
          <div className="rounded-2xl border border-dashed border-gray-300 p-10 text-center dark:border-violet-900/40">
            <Repeat className="mx-auto size-8 text-brand" />
            <p className="mt-2 font-medium text-gray-900 dark:text-white">No recurring tasks yet</p>
            <p className="mt-1 text-sm text-gray-500">For example: “Share yesterday&apos;s lead details” every working day, or “Monthly ad report” on the 1st.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {data.map((t) => <Row key={t.id} t={t} onEdit={() => setEditing({ id: t.id, form: fromItem(t) })} />)}
          </div>
        )}
    </div>
  );
}
