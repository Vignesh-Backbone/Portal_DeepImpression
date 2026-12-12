'use client';

/**
 * Marketplace cases for brands. Operations (Waseem and team) raise them; the brand's KAM gets a task; both follow the
 * updates here. Used on the Cases page (every brand in scope) and on a client's profile (one brand).
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { CASE_PLATFORMS, CASE_STATUSES, CASE_STATUS_TEXT, caseSummary, isClosed, type CaseStatus, type CaseUpdate } from '@/lib/brandCases';
import { TaskLink } from '@/components/tasks/TaskLink';

interface Case {
  id: string; clientId: string; client: string; kam: string | null; brand: string | null; platform: string; caseId: string; subject: string; details: string | null;
  status: CaseStatus; priority: string; showClient: boolean; raisedBy: string; createdAt: string; resolvedAt: string | null; age: number;
  task: { id: string; humanId: string; status: string } | null; updates: CaseUpdate[]; assigneeIds: string[]; assignees: string[];
}
interface Person { id: string; name: string }
interface Data { canRaise: boolean; clients: { id: string; name: string }[]; staff: Person[]; items: Case[] }

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const muted = 'text-xs text-gray-500 dark:text-gray-400';
const field = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 placeholder:text-gray-400 dark:border-white/15 dark:bg-surface-dark-3 dark:text-white dark:placeholder:text-violet-300/40';
const btn = 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/15 dark:text-gray-100 dark:hover:bg-white/5';
const primary = 'rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50';
const TONE: Record<CaseStatus, string> = {
  OPEN: 'bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', WAITING_MARKETPLACE: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  WAITING_BRAND: 'bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300', RESOLVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', CLOSED: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200',
};
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function send(url: string, method: string, body: unknown) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Could not save.');
  return j.data;
}

/** Tick the people working a case: Amazon and other platform cases often need several. */
function PeoplePicker({ staff, value, onChange }: { staff: Person[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const shown = staff.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <details className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-white/15">
      <summary className="cursor-pointer text-gray-800 dark:text-gray-100">{value.length ? `Assigned: ${staff.filter((p) => value.includes(p.id)).map((p) => p.name).join(', ')}` : 'Assign people (optional)'}</summary>
      <input className={cn(field, 'mt-2 w-full')} placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
      <div className="mt-2 grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
        {shown.map((p) => <label key={p.id} className="flex items-center gap-2 text-gray-800 dark:text-gray-100"><input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} /> {p.name}</label>)}
      </div>
    </details>
  );
}

function RaiseForm({ clients, staff, fixedClient, onDone }: { clients: Data['clients']; staff: Person[]; fixedClient?: string; onDone: () => void }) {
  const [f, setF] = useState({ clientId: fixedClient ?? '', brand: '', platform: 'Amazon India', caseId: '', subject: '', details: '', priority: 'NORMAL', showClient: true });
  const [who, setWho] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const go = async () => {
    setBusy(true);
    try { await send('/api/cases', 'POST', { ...f, assigneeIds: who }); toast.success(who.length ? 'Case logged. The KAM got a task and the people assigned were told.' : 'Case logged. A task went to the brand\'s KAM.'); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className={cn(card, 'grid gap-2 md:grid-cols-3')}>
      <div className="md:col-span-3 text-sm font-semibold text-gray-900 dark:text-white">Log a case raised with the marketplace</div>
      {!fixedClient ? <select className={field} value={f.clientId} onChange={(e) => set('clientId', e.target.value)} aria-label="Client"><option value="">Pick the client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select> : null}
      <input className={field} placeholder="Brand (if the client has several)" value={f.brand} onChange={(e) => set('brand', e.target.value)} aria-label="Brand" />
      <select className={field} value={f.platform} onChange={(e) => set('platform', e.target.value)} aria-label="Platform">{CASE_PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
      <input className={field} placeholder="Case ID from the marketplace" value={f.caseId} onChange={(e) => set('caseId', e.target.value)} aria-label="Case ID" />
      <input className={cn(field, 'md:col-span-2')} placeholder="Subject, e.g. Listing suppressed for ASIN B0…" value={f.subject} onChange={(e) => set('subject', e.target.value)} aria-label="Subject" />
      <div className="md:col-span-3"><PeoplePicker staff={staff} value={who} onChange={setWho} /></div>
      <textarea className={cn(field, 'md:col-span-3')} rows={2} placeholder="Details: ASINs, what was asked, what the marketplace said" value={f.details} onChange={(e) => set('details', e.target.value)} aria-label="Details" />
      <div className="flex flex-wrap items-center gap-3 md:col-span-3">
        <select className={field} value={f.priority} onChange={(e) => set('priority', e.target.value)} aria-label="Priority"><option value="NORMAL">Normal priority</option><option value="HIGH">High priority</option></select>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-100"><input type="checkbox" checked={f.showClient} onChange={(e) => set('showClient', e.target.checked)} /> Brand can see it</label>
        <button className={primary} disabled={busy || !f.clientId || f.caseId.trim().length < 2 || f.subject.trim().length < 3} onClick={go}>Log case</button>
      </div>
    </div>
  );
}

function Assign({ c, staff, onDone }: { c: Case; staff: Person[]; onDone: () => void }) {
  const [edit, setEdit] = useState(false), [who, setWho] = useState<string[]>(c.assigneeIds), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await send(`/api/cases/${c.id}`, 'PATCH', { assigneeIds: who }); toast.success('Assignment saved'); setEdit(false); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-100">
      <span>Assigned: {c.assignees.length ? c.assignees.join(', ') : 'only the KAM'}</span>
      {!edit ? <button className={btn} onClick={() => { setWho(c.assigneeIds); setEdit(true); }}>Change</button> : (
        <div className="flex w-full flex-col gap-2">
          <PeoplePicker staff={staff} value={who} onChange={setWho} />
          <div className="flex gap-2"><button className={primary} disabled={busy} onClick={save}>Save assignment</button><button className={btn} onClick={() => setEdit(false)}>Cancel</button></div>
        </div>
      )}
    </div>
  );
}

function UpdateForm({ c, onDone }: { c: Case; onDone: () => void }) {
  const [text, setText] = useState(''), [status, setStatus] = useState<CaseStatus>(c.status), [forClient, setForClient] = useState(false), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await send(`/api/cases/${c.id}`, 'PATCH', { text, status, client: forClient }); setText(''); toast.success('Update saved'); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input className={cn(field, 'min-w-64 flex-1')} placeholder="Add an update" value={text} onChange={(e) => setText(e.target.value)} aria-label="Update" />
      <select className={field} value={status} onChange={(e) => setStatus(e.target.value as CaseStatus)} aria-label="Status">{CASE_STATUSES.map((s) => <option key={s} value={s}>{CASE_STATUS_TEXT[s]}</option>)}</select>
      {c.showClient ? <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-100"><input type="checkbox" checked={forClient} onChange={(e) => setForClient(e.target.checked)} /> Brand sees this update</label> : null}
      <button className={primary} disabled={busy || (!text.trim() && status === c.status)} onClick={go}>Save</button>
    </div>
  );
}

export function CasesBoard({ clientId, focus }: { clientId?: string; focus?: string | null }) {
  const qc = useQueryClient();
  const [show, setShow] = useState<'open' | 'all'>('open'), [raise, setRaise] = useState(false), [open, setOpen] = useState<string | null>(focus ?? null), [q, setQ] = useState('');
  const { data, isLoading, error } = useQuery({
    queryKey: ['cases', clientId ?? 'all'],
    queryFn: async (): Promise<Data> => { const r = await fetch(`/api/cases${clientId ? `?clientId=${clientId}` : ''}`), j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load cases.'); return j.data; },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['cases'] });
  const items = useMemo(() => (data?.items ?? []).filter((c) => (show === 'all' || !isClosed(c.status)) && (!q || `${c.client} ${c.brand ?? ''} ${c.caseId} ${c.subject} ${c.platform}`.toLowerCase().includes(q.toLowerCase()))), [data, show, q]);
  const s = caseSummary(data?.items ?? []);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([['Open cases', s.open], ['Waiting on brand', s.waitingBrand], ['Open over 7 days', s.over7], ['Resolved, last 30 days', s.resolved30]] as [string, number][]).map(([l, v]) => (
          <div key={l} className={card}><div className={cn(muted, 'uppercase tracking-wide')}>{l}</div><div className="mt-1 text-xl font-semibold text-gray-900 dark:text-white">{v}</div></div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(field, 'min-w-56')} placeholder="Search case ID, brand, subject" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cases" />
        <select className={field} value={show} onChange={(e) => setShow(e.target.value as 'open' | 'all')} aria-label="Which cases"><option value="open">Open cases</option><option value="all">All cases</option></select>
        {data?.canRaise ? <button className={cn(primary, 'ml-auto')} onClick={() => setRaise((x) => !x)}>{raise ? 'Close' : 'Log a case'}</button> : null}
      </div>
      {raise && data ? <RaiseForm clients={data.clients} staff={data.staff ?? []} fixedClient={clientId} onDone={() => { setRaise(false); refresh(); }} /> : null}
      {error ? <div className={cn(card, 'text-sm text-red-700 dark:text-red-300')}>{(error as Error).message}</div> : null}
      {isLoading ? <div className={cn(card, muted)}>Loading cases…</div> : null}
      {data && !items.length ? <div className={cn(card, 'text-sm text-gray-700 dark:text-gray-100')}>{show === 'open' ? 'No open cases.' : 'No cases logged yet.'}</div> : null}
      {items.map((c) => (
        <div key={c.id} className={cn(card, c.priority === 'HIGH' && !isClosed(c.status) ? 'border-l-4 border-l-red-500' : '')}>
          <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
            <span className="font-mono text-sm font-semibold text-gray-900 dark:text-white">{c.caseId}</span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-white/10 dark:text-violet-200">{c.platform}</span>
            {!clientId ? <span className="text-sm font-medium text-gray-800 dark:text-gray-100">{c.client}{c.brand ? ` · ${c.brand}` : ''}</span> : c.brand ? <span className="text-sm text-gray-800 dark:text-gray-100">{c.brand}</span> : null}
            <span className="min-w-0 flex-1 truncate text-sm text-gray-700 dark:text-gray-100">{c.subject}</span>
            {c.assignees.length ? <span className={muted}>{c.assignees.join(', ')}</span> : null}
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', TONE[c.status])}>{CASE_STATUS_TEXT[c.status]}</span>
            <span className={muted}>{c.age}d</span>
          </button>
          {open === c.id ? (
            <div className="mt-3 border-t border-gray-100 pt-3 dark:border-white/10">
              <div className={muted}>Raised by {c.raisedBy} on {when(c.createdAt)} · KAM {c.kam ?? 'not set'} · {c.showClient ? 'brand can see it' : 'hidden from the brand'}
                {c.task ? <> · task <TaskLink className="text-violet-700 underline dark:text-violet-300" taskId={c.task.id}>{c.task.humanId}</TaskLink></> : null}</div>
              <Assign c={c} staff={data?.staff ?? []} onDone={refresh} />
              {c.details ? <p className="mt-2 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-100">{c.details}</p> : null}
              <ol className="mt-3 flex flex-col gap-1.5 border-l-2 border-gray-200 pl-3 dark:border-white/15">
                {c.updates.map((u, i) => (
                  <li key={i} className="text-sm text-gray-800 dark:text-gray-100"><span className={muted}>{when(u.at)} · {u.byName}{u.client ? ' · shared with brand' : ''}</span><br />{u.text}</li>
                ))}
              </ol>
              <UpdateForm c={c} onDone={refresh} />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
