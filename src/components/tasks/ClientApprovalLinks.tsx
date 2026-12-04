'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Loader2, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface LinkRow { id: string; sentTo: string | null; createdAt: string; expiresAt: string; decidedAt: string | null; feedback: string | null; state: 'OPEN' | 'APPROVED' | 'CHANGES' | 'EXPIRED' | 'REVOKED'; createdBy: string | null }

const STATE: Record<LinkRow['state'], { label: string; cls: string }> = {
  OPEN:     { label: 'Waiting',          cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  APPROVED: { label: 'Approved',         cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  CHANGES:  { label: 'Changes asked',    cls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300' },
  EXPIRED:  { label: 'Expired',          cls: 'bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400' },
  REVOKED:  { label: 'Withdrawn',        cls: 'bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400' },
};

/** In the task panel: make a no-sign-in link the client uses to approve the work or ask for changes. */
export function ClientApprovalLinks({ taskId, closed }: { taskId: string; closed: boolean }) {
  const qc = useQueryClient();
  const key = ['tasks', 'approval-links', taskId];
  const { data: links = [] } = useQuery({
    queryKey: key,
    queryFn: async (): Promise<LinkRow[]> => { const r = await fetch(`/api/tasks/${taskId}/approval-links`); if (!r.ok) return []; return (await r.json()).data; },
    staleTime: 30_000,
  });
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function make() {
    setBusy(true);
    try {
      const r = await fetch(`/api/tasks/${taskId}/approval-links`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentTo: sentTo.trim() || undefined }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not make the link');
      setFresh(j.data.url); setSentTo(''); setCopied(false);
      void qc.invalidateQueries({ queryKey: key });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  async function revoke(id: string) {
    await fetch(`/api/tasks/${taskId}/approval-links?linkId=${id}`, { method: 'DELETE' });
    void qc.invalidateQueries({ queryKey: key });
  }

  async function copy() {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh); setCopied(true); toast.success('Link copied. Send it to the client.'); } catch { /* select manually */ }
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5">
        <Send className="w-3.5 h-3.5 text-gray-400 dark:text-violet-300/45" />
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Client approval</p>
      </div>
      <p className="mb-2 text-xs text-gray-400 dark:text-violet-300/45">A link the client opens without signing in. They see the deliverable links above and can approve or ask for changes; the task moves on its own.</p>

      {fresh && (
        <div className="mb-2 rounded-lg border border-brand/30 bg-brand/5 p-2">
          <p className="mb-1 text-[11px] font-medium text-brand">New link (shown only now, copy it):</p>
          <div className="flex items-center gap-1.5">
            <input readOnly value={fresh} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-md bg-white px-2 py-1 font-mono text-[11px] text-gray-700 dark:bg-surface-dark-3 dark:text-violet-100" />
            <button onClick={copy} className="flex items-center gap-1 rounded-md bg-brand px-2 py-1 text-xs font-medium text-white hover:bg-brand-hover">{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
      )}

      {!closed && (
        <div className="mb-2 flex items-center gap-1.5">
          <input value={sentTo} onChange={(e) => setSentTo(e.target.value)} maxLength={120} placeholder="For (e.g. Priya at Energyman)" className="flex-1 text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 placeholder:text-gray-400 focus:ring-2 focus:ring-brand focus:outline-none" />
          <button onClick={make} disabled={busy} className="flex items-center gap-1 rounded-md bg-brand px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-hover disabled:opacity-50">
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Get link
          </button>
        </div>
      )}

      {links.length > 0 && (
        <ul className="space-y-1.5">
          {links.map((l) => (
            <li key={l.id} className="rounded-md bg-gray-50 px-2 py-1.5 text-xs dark:bg-surface-dark-3">
              <div className="flex items-center gap-2">
                <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold', STATE[l.state].cls)}>{STATE[l.state].label}</span>
                <span className="min-w-0 flex-1 truncate text-gray-600 dark:text-violet-200/70">{l.sentTo || 'Client'} · {new Date(l.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{l.createdBy ? ` · by ${l.createdBy}` : ''}</span>
                {l.state === 'OPEN' && <button onClick={() => revoke(l.id)} title="Withdraw this link" className="p-0.5 text-gray-400 hover:text-status-absent"><X className="size-3.5" /></button>}
              </div>
              {l.feedback && <p className="mt-1 whitespace-pre-line text-gray-500 dark:text-violet-300/60">“{l.feedback}”</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
