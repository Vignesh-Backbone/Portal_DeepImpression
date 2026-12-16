'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, LayoutTemplate, Loader2, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import { useAuth } from '@/hooks/useAuth';
import { useClients } from '@/hooks/useClients';
import { useProjects } from '@/hooks/useProjects';
import { useEmployeeList } from '@/hooks/useTasks';
import { formatEffort } from '@/lib/effortUtils';

type Priority = 'P0' | 'P1' | 'P2' | 'P3';
type Team = '' | 'MARKETING' | 'DESIGN' | 'DEV' | 'KEY_ACCOUNTS' | 'OPS' | 'WAREHOUSE' | 'ADS';
interface Item { title: string; description?: string | null; team?: Team | null; priority: Priority; estimatedMinutes: number; dueInDays?: number | null; assigneeId?: string | null }
interface Template { id: string; name: string; description: string | null; items: Item[]; createdById: string; createdBy: string | null; updatedAt: string }

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white';
const label = 'mb-1 block text-xs font-medium text-gray-600 dark:text-violet-300/70';
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const blankItem = (): Item => ({ title: '', priority: 'P2', estimatedMinutes: 60, dueInDays: null, team: null, assigneeId: null });

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? 'Something went wrong');
  return (j as { data: T }).data;
}

// ── Editor ────────────────────────────────────────────────────────────────────

function TemplateEditor({ initial, onClose }: { initial?: Template; onClose: () => void }) {
  const qc = useQueryClient();
  const people = useEmployeeList();
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [items, setItems] = useState<Item[]>(initial?.items?.length ? initial.items : [blankItem()]);
  const [err, setErr] = useState<string | null>(null);
  const setItem = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = useMutation({
    mutationFn: () => api(initial ? `/api/task-templates/${initial.id}` : '/api/task-templates', {
      method: initial ? 'PUT' : 'POST',
      body: JSON.stringify({ name, description: description || null, items: items.map((x) => ({ ...x, team: x.team || null, assigneeId: x.assigneeId || null, description: x.description || null })) }),
    }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['task-templates'] }); toast.success('Template saved'); onClose(); },
    onError: (e) => setErr((e as Error).message),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-auto bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="my-8 w-full max-w-3xl rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-violet-900/40 dark:bg-surface-dark-3">
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">{initial ? 'Edit template' : 'New template'}</h2>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white" aria-label="Close"><X className="size-4" /></button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }} className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label} htmlFor="t-name">Name</label><input id="t-name" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Website launch" maxLength={120} /></div>
            <div><label className={label} htmlFor="t-desc">What it's for (optional)</label><input id="t-desc" className={input} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Everything for a new client website" /></div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className={label}>Tasks ({items.length})</span>
              <span className="text-[11px] text-gray-400">“Due after” counts working days from the start date you pick when using it.</span>
            </div>
            <div className="space-y-2">
              {items.map((it, i) => (
                <div key={i} className="rounded-xl border border-gray-200 p-3 dark:border-violet-900/40">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 w-5 shrink-0 text-xs font-semibold text-gray-400">{i + 1}</span>
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-12">
                      <input aria-label="Task title" className={cn(input, 'sm:col-span-12')} value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} placeholder="Task title" maxLength={200} />
                      <select aria-label="Priority" className={cn(input, 'sm:col-span-2')} value={it.priority} onChange={(e) => setItem(i, { priority: e.target.value as Priority })}>
                        <option value="P0">Urgent</option><option value="P1">High</option><option value="P2">Normal</option><option value="P3">Low</option>
                      </select>
                      <select aria-label="Team" className={cn(input, 'sm:col-span-2')} value={it.team ?? ''} onChange={(e) => setItem(i, { team: (e.target.value || null) as Team | null })}>
                        <option value="">Any team</option><option value="DESIGN">Design</option><option value="KEY_ACCOUNTS">Key Accounts</option><option value="OPS">Ops</option><option value="WAREHOUSE">Warehouse</option><option value="ADS">Ads</option>
                      </select>
                      <div className="flex items-center gap-1 sm:col-span-3">
                        <input aria-label="Estimate in minutes" type="number" min={5} max={6000} step={15} className={input} value={it.estimatedMinutes} onChange={(e) => setItem(i, { estimatedMinutes: Number(e.target.value) || 0 })} />
                        <span className="text-xs text-gray-500">min</span>
                      </div>
                      <div className="flex items-center gap-1 sm:col-span-2">
                        <input aria-label="Due after working days" type="number" min={0} max={365} placeholder="Due" className={input} value={it.dueInDays ?? ''} onChange={(e) => setItem(i, { dueInDays: e.target.value === '' ? null : Number(e.target.value) })} />
                        <span className="text-xs text-gray-500">d</span>
                      </div>
                      <select aria-label="Person" className={cn(input, 'sm:col-span-3')} value={it.assigneeId ?? ''} onChange={(e) => setItem(i, { assigneeId: e.target.value || null })}>
                        <option value="">Nobody yet</option>
                        {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" title="Duplicate" onClick={() => setItems((xs) => [...xs.slice(0, i + 1), { ...xs[i] }, ...xs.slice(i + 1)])} className="rounded p-1 text-gray-400 hover:text-brand"><Copy className="size-3.5" /></button>
                      <button type="button" title="Remove" disabled={items.length === 1} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="rounded p-1 text-gray-400 hover:text-status-absent disabled:opacity-30"><Trash2 className="size-3.5" /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setItems((xs) => [...xs, blankItem()])} disabled={items.length >= 40} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-brand hover:text-brand dark:border-violet-900/50 dark:text-violet-200"><Plus className="size-3.5" /> Add a task</button>
          </div>

          {err && <p className="text-xs text-status-absent">{err}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
            <button type="submit" disabled={save.isPending} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50">{save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save template</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Use a template ───────────────────────────────────────────────────────────

function ApplyDialog({ template, onClose }: { template: Template; onClose: () => void }) {
  const qc = useQueryClient();
  const clients = useClients();
  const [clientId, setClientId] = useState('');
  const projects = useProjects(clientId || undefined);
  const people = useEmployeeList();
  const [projectId, setProjectId] = useState('');
  const [startDate, setStartDate] = useState(today());
  const [assigneeId, setAssigneeId] = useState('');
  const [prefix, setPrefix] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const c = (clients.data ?? []).find((x) => x.id === clientId);
    setPrefix(c ? `[${c.name}]` : '');
  }, [clientId, clients.data]);

  const apply = useMutation({
    mutationFn: () => api<{ created: number }>(`/api/task-templates/${template.id}/apply`, {
      method: 'POST', body: JSON.stringify({ clientId, projectId: projectId || null, startDate, assigneeId: assigneeId || null, prefix: prefix || null }),
    }),
    onSuccess: (d) => { void qc.invalidateQueries({ queryKey: ['tasks'] }); toast.success(`${d.created} task${d.created === 1 ? '' : 's'} created`); onClose(); },
    onError: (e) => setErr((e as Error).message),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={(e) => { e.preventDefault(); if (!clientId) { setErr('Choose a client.'); return; } setErr(null); apply.mutate(); }} className="w-full max-w-md space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-xl dark:border-violet-900/40 dark:bg-surface-dark-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Use “{template.name}”</h2>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white" aria-label="Close"><X className="size-4" /></button>
        </div>
        <p className="text-xs text-gray-500">Creates {template.items.length} task{template.items.length === 1 ? '' : 's'} in To Do.</p>
        <div><label className={label} htmlFor="a-client">Client</label>
          <select id="a-client" className={input} value={clientId} onChange={(e) => { setClientId(e.target.value); setProjectId(''); }}>
            <option value="">Choose…</option>{(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div><label className={label} htmlFor="a-project">Project (optional)</label>
          <select id="a-project" className={input} value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={!clientId}>
            <option value="">None</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={label} htmlFor="a-start">Start date</label><input id="a-start" type="date" className={input} value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
          <div><label className={label} htmlFor="a-who">Tasks with nobody go to</label>
            <select id="a-who" className={input} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">Leave unassigned</option>{(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
        </div>
        <div><label className={label} htmlFor="a-prefix">Put in front of every title</label><input id="a-prefix" className={input} value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={60} placeholder="[Client]" /></div>
        {err && <p className="text-xs text-status-absent">{err}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
          <button type="submit" disabled={apply.isPending} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50">{apply.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Create the tasks</button>
        </div>
      </form>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function TaskTemplatesPage() {
  const { setPageTitle } = useUIStore();
  const { user, isAdmin } = useAuth();
  const qc = useQueryClient();
  useEffect(() => { setPageTitle('Task templates'); }, [setPageTitle]);
  const { data: templates = [], isLoading } = useQuery({ queryKey: ['task-templates'], queryFn: () => api<Template[]>('/api/task-templates') });
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const [using, setUsing] = useState<Template | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api(`/api/task-templates/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['task-templates'] }); toast.success('Template removed'); },
    onError: (e) => toast.error((e as Error).message),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const myId = (user as any)?.id as string | undefined;

  return (
    <div className="mx-auto max-w-5xl pb-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/tasks" className="mb-1 inline-flex items-center gap-1 text-xs text-gray-500 hover:text-brand"><ArrowLeft className="size-3.5" /> Task Board</Link>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Task templates</h1>
          <p className="text-sm text-gray-500">A set of tasks you make again and again, like a website launch or a monthly report. Use one to create them all at once for a client.</p>
        </div>
        <button onClick={() => setEditing('new')} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"><Plus className="size-4" /> New template</button>
      </div>

      {isLoading ? (
        <div className="grid place-items-center py-16"><Loader2 className="size-5 animate-spin text-brand" /></div>
      ) : templates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 p-10 text-center dark:border-violet-900/50">
          <LayoutTemplate className="mx-auto size-8 text-brand" />
          <p className="mt-3 text-sm font-medium text-gray-900 dark:text-white">No templates yet</p>
          <p className="mt-1 text-sm text-gray-500">Make one for work you repeat for every client.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {templates.map((t) => {
            const total = t.items.reduce((s, i) => s + (i.estimatedMinutes || 0), 0);
            const canEdit = isAdmin || t.createdById === myId;
            return (
              <div key={t.id} className="flex flex-col rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-surface-dark-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-gray-900 dark:text-white">{t.name}</h2>
                    {t.description && <p className="mt-0.5 text-sm text-gray-500">{t.description}</p>}
                  </div>
                  <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand">{t.items.length} tasks · {formatEffort(total)}</span>
                </div>
                <ol className="mt-3 flex-1 space-y-1 text-sm text-gray-600 dark:text-violet-200/70">
                  {t.items.slice(0, 6).map((i, n) => <li key={n} className="truncate">{n + 1}. {i.title}{i.dueInDays != null && <span className="text-xs text-gray-400"> · day {i.dueInDays}</span>}</li>)}
                  {t.items.length > 6 && <li className="text-xs text-gray-400">and {t.items.length - 6} more</li>}
                </ol>
                <div className="mt-4 flex items-center gap-2">
                  <button onClick={() => setUsing(t)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover"><Play className="size-3.5" /> Use</button>
                  {canEdit && <button onClick={() => setEditing(t)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-gray-100 dark:hover:bg-white/5"><Pencil className="size-3.5" /> Edit</button>}
                  {canEdit && <button onClick={() => { if (confirm(`Remove the “${t.name}” template? Tasks already made from it stay.`)) del.mutate(t.id); }} className="ml-auto rounded-lg p-1.5 text-gray-400 hover:text-status-absent" title="Remove"><Trash2 className="size-4" /></button>}
                </div>
                {t.createdBy && <p className="mt-2 text-[11px] text-gray-400">Made by {t.createdBy}</p>}
              </div>
            );
          })}
        </div>
      )}

      {editing && <TemplateEditor initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {using && <ApplyDialog template={using} onClose={() => setUsing(null)} />}
    </div>
  );
}
