'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, NotebookPen } from 'lucide-react';
import { toast } from 'sonner';

interface TeamRow { id: string; name: string; fathom: boolean; problem: string | null; calendar: 'FULL' | 'READ' | 'NO' }
interface State { connected: boolean; lastPullAt: string | null; lastError: string | null; team?: TeamRow[] }
const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-violet-900/40 dark:text-violet-200 dark:hover:bg-white/5';

/** Settings → Calendar & meetings: connect my own Fathom, so my meeting minutes come into Desk. */
export function FathomCard() {
  const qc = useQueryClient();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({
    queryKey: ['me', 'fathom'],
    queryFn: async (): Promise<State> => { const r = await fetch('/api/me/fathom'); if (!r.ok) throw new Error(); return (await r.json()).data; },
  });

  async function call(method: 'PUT' | 'POST' | 'DELETE', body?: object) {
    const r = await fetch('/api/me/fathom', { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? 'That did not work. Please try again.');
    return j.data;
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); void qc.invalidateQueries({ queryKey: ['me', 'fathom'] }); void qc.invalidateQueries({ queryKey: ['meetings'] }); }
  }
  const pull = async () => {
    const d = await call('POST') as { found: number; added: number; tasks: number; otherAccounts: number };
    toast.success(`${d.added} new meeting${d.added === 1 ? '' : 's'} and ${d.tasks} task${d.tasks === 1 ? '' : 's'} added.${d.otherAccounts ? ` ${d.otherAccounts} left out: not recorded from a Backbone account.` : ''}`);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Fathom meeting minutes</h2>
        <p className="mt-1 max-w-xl text-xs text-gray-500 dark:text-violet-300/55">
          Connect your Fathom once. Desk then brings in the meetings you record, four times a day, and makes tasks from the action points.
          Vineeth and Anju can read all of them. Arun and the brand&apos;s KAM can read brand meetings, and you can always read your own.
          A brand sees the minutes of a meeting its people were in, unless you hide it on the Meetings page.
        </p>
      </div>
      <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-violet-900/40">
        {!data ? <p className="text-sm text-gray-500">Checking…</p> : data.connected ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-white"><Check className="size-4 text-emerald-500" /> Connected</p>
              <p className="text-xs text-gray-500">{data.lastPullAt ? `Last pull ${new Date(data.lastPullAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : 'Not pulled yet'}</p>
            </div>
            <button type="button" disabled={busy} onClick={() => void run(pull)} className={btn}>{busy ? <Loader2 className="size-4 animate-spin" /> : <NotebookPen className="size-4" />} Pull now</button>
            <button type="button" disabled={busy} onClick={() => void run(async () => { await call('DELETE'); toast.success('Fathom disconnected. Minutes already in Desk stay.'); })} className={btn}>Disconnect</button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await call('PUT', { key }); setKey(''); toast.success('Fathom connected'); await pull(); }); }} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-violet-100/80">
              <li>Open Fathom, signed in with your Backbone email, then go to User Settings → API Access.</li>
              <li>Create a key and copy it.</li>
              <li>Paste it here. Desk keeps it encrypted and never shows it again.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <input type="password" autoComplete="off" aria-label="Fathom key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Your Fathom key" className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-violet-900/40 dark:bg-surface-dark-2" />
              <button type="submit" disabled={busy || key.trim().length < 10} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50">{busy && <Loader2 className="size-4 animate-spin" />} Connect Fathom</button>
            </div>
          </form>
        )}
        {data?.lastError && <p className="text-xs text-amber-600 dark:text-amber-400">{data.lastError}</p>}
      </div>
      {data?.team && (
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Who is connected (admins see this)</h3>
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-violet-900/40">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Fathom</th><th className="px-4 py-2 font-medium">Google Calendar</th></tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
                {data.team.map((t) => (
                  <tr key={t.id}><td className="px-4 py-2 text-gray-900 dark:text-white">{t.name}</td>
                    <td className="px-4 py-2 text-gray-600 dark:text-violet-200/70">{t.fathom ? t.problem ? `Problem: ${t.problem}` : 'Connected' : 'Not yet'}</td>
                    <td className="px-4 py-2 text-gray-600 dark:text-violet-200/70">{t.calendar === 'FULL' ? 'Connected' : t.calendar === 'READ' ? 'Reading only, connect again' : 'Not yet'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
