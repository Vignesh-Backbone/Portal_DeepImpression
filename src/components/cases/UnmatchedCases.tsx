'use client';

/** Case IDs read from mails that named no brand. Ops (and admins, Arun) pick the brand and platform, and the case is made. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CASE_PLATFORMS } from '@/lib/brandCases';

interface Item { caseId: string; text: string; subject: string; at: string; platform?: string }
interface Data { items: Item[]; clients: { id: string; name: string }[] }
const field = 'rounded-md border border-gray-200 bg-white px-2 py-1 text-sm text-gray-900 dark:border-white/15 dark:bg-white/5 dark:text-gray-100';
const when = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const platformOk = (p?: string) => (CASE_PLATFORMS as readonly string[]).includes(p ?? '') ? p! : 'Amazon India';

function Row({ item, clients, done }: { item: Item; clients: Data['clients']; done: () => void }) {
  const [clientId, setClientId] = useState(''), [platform, setPlatform] = useState(platformOk(item.platform)), [busy, setBusy] = useState(false);
  const send = async (payload: object) => {
    setBusy(true);
    try {
      const r = await fetch('/api/cases/unmatched', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: item.caseId, ...payload }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not save.');
      toast.success(j.data.dismissed ? `${item.caseId} removed` : j.data.existed ? `${item.caseId} was already a case` : `Case ${item.caseId} logged for ${j.data.client}`);
      done();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-gray-100 py-2 first:border-t-0 dark:border-white/10">
      <div className="text-sm text-gray-800 dark:text-gray-100"><span className="font-mono">{item.caseId}</span> · {item.text}</div>
      <div className="text-xs text-gray-500 dark:text-gray-400">From &quot;{item.subject}&quot;, {when(item.at)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={field} value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label={`Brand for ${item.caseId}`}>
          <option value="">Pick the brand…</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className={field} value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label={`Platform for ${item.caseId}`}>{CASE_PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
        <button className="rounded-lg bg-violet-600 px-3 py-1 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50" disabled={busy || !clientId} onClick={() => send({ clientId, platform })}>Log case</button>
        <button className="text-sm text-gray-500 underline disabled:opacity-50 dark:text-gray-400" disabled={busy} onClick={() => send({ dismiss: true })}>Not a case</button>
      </div>
    </div>
  );
}

export function UnmatchedCases() {
  const qc = useQueryClient(), [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ['cases-unmatched'], retry: false, queryFn: async (): Promise<Data | null> => { const r = await fetch('/api/cases/unmatched'); return r.ok ? (await r.json()).data : null; } });
  if (!data?.items.length) return null;
  const done = () => { qc.invalidateQueries({ queryKey: ['cases-unmatched'] }); qc.invalidateQueries({ queryKey: ['cases'] }); };
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-400/30 dark:bg-amber-500/10">
      <button className="font-medium text-amber-800 underline dark:text-amber-200" onClick={() => setOpen((o) => !o)}>
        {data.items.length} case ID{data.items.length > 1 ? 's' : ''} from mails need a brand. {open ? 'Hide' : 'Sort them out'}
      </button>
      {open ? <div className="mt-2">{data.items.map((it) => <Row key={it.caseId} item={it} clients={data.clients} done={done} />)}</div> : null}
    </div>
  );
}
