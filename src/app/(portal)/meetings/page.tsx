'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ExternalLink, Eye, EyeOff, NotebookPen } from 'lucide-react';
import { toast } from 'sonner';
import { useUIStore } from '@/store/useUIStore';
import { cn } from '@/lib/utils';
import { ITEM_STATE_TEXT, type ItemState } from '@/lib/meetings';
import { NewMeeting } from '@/components/meetings/NewMeeting';
import { TaskLink } from '@/components/tasks/TaskLink';

interface Item { text: string; owner: string | null; momId: string | null; state: ItemState; task: { id: string; humanId: string; assignee: string | null; dueDate: string | null } | null }
interface Row {
  id: string; source: 'FATHOM' | 'WISPR'; title: string; startAt: string; minutes: number | null; recordedBy: string | null; attendees: string | null;
  summary: string | null; link: string | null; kind: 'CLIENT' | 'PROSPECT' | 'INTERNAL'; showClient: boolean;
  clientId: string | null; clientName: string | null; leadId: string | null; leadName: string | null; canEdit: boolean; items: Item[];
}

const KIND: Record<Row['kind'], { label: string; cls: string }> = {
  CLIENT:   { label: 'Client',   cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300' },
  PROSPECT: { label: 'Prospect', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  INTERNAL: { label: 'Internal', cls: 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-300' },
};
const STATE_CLS: Record<ItemState, string> = {
  DONE: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  IN_PROGRESS: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  OPEN: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  NO_TASK: 'bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400',
};
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function MeetingCard({ m, open, onToggle, clients }: { m: Row; open: boolean; onToggle: () => void; clients: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const done = m.items.filter((i) => i.state === 'DONE').length;
  async function patch(body: object) {
    const r = await fetch(`/api/meetings/${m.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error ?? 'Could not save'); return; }
    toast.success('Saved'); void qc.invalidateQueries({ queryKey: ['meetings'] });
  }
  return (
    <div id={`m-${m.id}`} className="rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
      <button type="button" onClick={onToggle} className="flex w-full flex-wrap items-center gap-2 p-4 text-left">
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', KIND[m.kind].cls)}>{KIND[m.kind].label}</span>
        <span className="text-sm font-semibold text-gray-900 dark:text-white">{m.title}</span>
        {(m.clientName || m.leadName) && <span className="text-sm text-gray-500 dark:text-violet-300/60">· {m.clientName ?? m.leadName}</span>}
        <span className="ml-auto flex items-center gap-3 text-xs text-gray-500 dark:text-violet-300/60">
          {m.items.length > 0 && <span>{done}/{m.items.length} points done</span>}
          <span>{when(m.startAt)}</span>
          <span className="rounded bg-gray-100 px-1.5 py-0.5 dark:bg-white/5">{m.source === 'FATHOM' ? 'Fathom' : 'Wispr Flow'}</span>
          <ChevronDown className={cn('h-4 w-4 transition', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-gray-100 p-4 dark:border-violet-900/30">
          <p className="text-xs text-gray-500 dark:text-violet-300/60">
            {[m.minutes ? `${m.minutes} min` : '', m.recordedBy ? `Recorded by ${m.recordedBy}` : '', m.attendees ? `With ${m.attendees}` : ''].filter(Boolean).join(' · ')}
            {m.link && <> · <a href={m.link} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-brand hover:underline">{m.source === 'FATHOM' ? 'Recording and full notes' : 'Minutes folder'} <ExternalLink className="h-3 w-3" /></a></>}
          </p>
          {m.summary && <div className="whitespace-pre-line text-sm text-gray-700 dark:text-violet-100/80">{m.summary}</div>}
          {m.items.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400 dark:text-violet-300/45">Action points</p>
              <ul className="divide-y divide-gray-100 dark:divide-violet-900/30">
                {m.items.map((i, n) => (
                  <li key={n} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATE_CLS[i.state])}>{ITEM_STATE_TEXT[i.state]}</span>
                    <span className="min-w-[200px] flex-1 text-gray-800 dark:text-violet-100/85">{i.text}</span>
                    <span className="text-xs text-gray-500 dark:text-violet-300/60">{i.task?.assignee ?? i.owner ?? ''}</span>
                    {i.task && <TaskLink taskId={i.task.id} className="text-xs font-medium text-brand hover:underline">{i.task.humanId}</TaskLink>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {m.canEdit && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 p-3 text-sm dark:bg-white/5">
              <label className="flex items-center gap-2 text-gray-600 dark:text-violet-200/70">Belongs to
                <select value={m.clientId ?? ''} onChange={(e) => void patch({ clientId: e.target.value || null })} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-sm dark:border-violet-900/40 dark:bg-surface-dark-3">
                  <option value="">{m.leadName ? `Prospect: ${m.leadName}` : 'No client (internal or prospect)'}</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {m.kind === 'CLIENT' && (
                <button type="button" onClick={() => void patch({ showClient: !m.showClient })} className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-100">
                  {m.showClient ? <><Eye className="h-3.5 w-3.5" /> Shown on the client dashboard · hide</> : <><EyeOff className="h-3.5 w-3.5" /> Hidden from the client · show</>}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Meetings() {
  const params = useSearchParams();
  const [kind, setKind] = useState<'' | Row['kind']>('');
  const [client, setClient] = useState(params.get('client') ?? '');
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const { data = [], isLoading } = useQuery({
    queryKey: ['meetings'],
    queryFn: async (): Promise<Row[]> => { const r = await fetch('/api/meetings'); if (!r.ok) return []; return (await r.json()).data; },
    staleTime: 30_000,
  });
  const { data: clients = [] } = useQuery({
    queryKey: ['clients', 'names'],
    queryFn: async (): Promise<{ id: string; name: string; status: string; contactName?: string | null; contactEmail?: string | null }[]> => { const r = await fetch('/api/clients'); if (!r.ok) return []; return (await r.json()).data; },
    staleTime: 300_000,
  });
  const active = useMemo(() => clients.filter((c) => c.status === 'ACTIVE').map((c) => ({ id: c.id, name: c.name, contactName: c.contactName, contactEmail: c.contactEmail })), [clients]);
  const rows = data.filter((m) => (!kind || m.kind === kind) && (!client || m.clientId === client));
  const openPoints = data.reduce((n, m) => n + m.items.filter((i) => i.state !== 'DONE').length, 0);
  useEffect(() => { if (open) document.getElementById(`m-${open}`)?.scrollIntoView({ block: 'center' }); }, [open, data.length]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['', 'CLIENT', 'PROSPECT', 'INTERNAL'] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', kind === k ? 'bg-brand text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-violet-200/70 dark:hover:bg-white/5')}>
            {k ? KIND[k].label : 'All'}
          </button>
        ))}
        <select value={client} onChange={(e) => setClient(e.target.value)} className="ml-auto rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-violet-900/40 dark:bg-surface-dark-3">
          <option value="">Every client</option>
          {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <span className="text-sm text-gray-500 dark:text-violet-300/60">{openPoints} open action points</span>
        <NewMeeting clients={active} />
      </div>
      {isLoading ? <p className="text-sm text-gray-500">Loading…</p>
        : !rows.length ? <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 dark:border-violet-900/40 dark:bg-surface-dark-3">No meetings here yet. Connect your Fathom in Settings → Calendar &amp; meetings and the minutes come in on their own.</p>
        : rows.map((m) => <MeetingCard key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} clients={active} />)}
    </div>
  );
}

export default function MeetingsPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Meetings (MOM)'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex items-start gap-3">
        <NotebookPen className="mt-1 h-5 w-5 text-brand" />
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Meetings (MOM)</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">Minutes of every Fathom and Wispr Flow meeting. Action points become tasks, and each one shows its task&apos;s status here, on the client dashboard and in the Sales Funnel.</p>
        </div>
      </div>
      <Suspense fallback={null}><Meetings /></Suspense>
    </div>
  );
}
