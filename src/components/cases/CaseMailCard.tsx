'use client';

/** Admins only: connect the mailbox the Ops team copy (info@), read past mails into Cases, see IDs that matched no brand. */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';

interface State { mailbox: string; connected: boolean; email: string | null; lastScanAt: string | null; lastScan: { scanned: number; created: number; updated: number; days: number } | null; unmatched: { caseId: string; text: string; subject: string; at: string }[] }
const btn = 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/15 dark:text-gray-100 dark:hover:bg-white/10';
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function CaseMailCard() {
  const qc = useQueryClient(), sp = useSearchParams();
  const { data } = useQuery({ queryKey: ['case-mail'], retry: false, queryFn: async (): Promise<State | null> => { const r = await fetch('/api/admin/case-mail'); if (!r.ok) return null; return (await r.json()).data; } });
  const [days, setDays] = useState('180'), [busy, setBusy] = useState<string | null>(null), [open, setOpen] = useState(false);
  useEffect(() => {
    if (sp?.get('mail') === 'connected') toast.success('Mailbox connected. Read the past mails to fill Cases.');
    if (sp?.get('mailError')) toast.error(sp.get('mailError'));
  }, [sp]);
  if (!data) return null;
  const scan = async () => {
    let next: string | null = null, tot = { scanned: 0, created: 0, updated: 0, unmatched: 0 };
    try {
      do {
        setBusy(`Reading mails… ${tot.scanned} so far`);
        const r: Response = await fetch("/api/admin/case-mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days: Number(days), pageToken: next }) });
        const j: { error?: string; data: { scanned: number; created: number; updated: number; unmatched: number; next: string | null } } = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not read the mailbox.');
        tot = { scanned: tot.scanned + j.data.scanned, created: tot.created + j.data.created, updated: tot.updated + j.data.updated, unmatched: tot.unmatched + j.data.unmatched };
        next = j.data.next;
      } while (next);
      toast.success(`Read ${tot.scanned} mails: ${tot.created} new cases, ${tot.updated} updates${tot.unmatched ? `, ${tot.unmatched} IDs with no brand` : ''}.`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); qc.invalidateQueries({ queryKey: ['case-mail'] }); qc.invalidateQueries({ queryKey: ['cases'] }); }
  };
  const disconnect = async () => { await fetch('/api/admin/case-mail', { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['case-mail'] }); };
  const clear = async () => { await fetch('/api/admin/case-mail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clearUnmatched: true }) }); qc.invalidateQueries({ queryKey: ['case-mail'] }); };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-gray-900 dark:text-gray-100">Cases from mail</span>
        {data.connected ? (
          <>
            <span className="text-gray-600 dark:text-gray-300">Reading mails copied to {data.mailbox} from {data.email ?? 'the connected account'}, every evening at 9 pm.{data.lastScanAt ? ` Last read ${when(data.lastScanAt)}${data.lastScan ? ` (${data.lastScan.scanned} mails, ${data.lastScan.created} new, ${data.lastScan.updated} updates)` : ''}.` : ''}</span>
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <label className="text-gray-600 dark:text-gray-300">Last <input className="w-16 rounded-md border border-gray-200 bg-white px-2 py-1 text-gray-900 dark:border-white/15 dark:bg-white/5 dark:text-gray-100" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days to read" /> days</label>
              <button className={btn} disabled={!!busy || !(Number(days) > 0)} onClick={scan}>{busy ?? 'Read mails now'}</button>
              <button className={btn} disabled={!!busy} onClick={disconnect}>Disconnect</button>
            </span>
          </>
        ) : (
          <>
            <span className="text-gray-600 dark:text-gray-300">Connect {data.mailbox} (or any mailbox that receives those mails) to log case IDs automatically.</span>
            <a className={`${btn} ml-auto`} href="/api/admin/case-mail/connect">Connect the mailbox</a>
          </>
        )}
      </div>
      {data.unmatched.length ? (
        <div className="mt-2">
          <button className="text-sm text-amber-700 underline dark:text-amber-300" onClick={() => setOpen((o) => !o)}>{data.unmatched.length} case IDs found in mails with no brand named. {open ? 'Hide' : 'Show'}</button>
          {open ? (
            <div className="mt-2 flex flex-col gap-1">
              {data.unmatched.map((u) => <div key={u.caseId} className="text-gray-700 dark:text-gray-200"><span className="font-mono">{u.caseId}</span> · {u.text} <span className="text-gray-500 dark:text-gray-400">({u.subject}, {when(u.at)})</span></div>)}
              <div className="text-gray-500 dark:text-gray-400">Log these by hand with &quot;Log case&quot; if they belong to a brand. <button className="underline" onClick={clear}>Clear this list</button></div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
