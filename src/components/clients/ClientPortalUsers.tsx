'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Loader2, Plus, Send, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { FIELD } from '@/components/clients/ClientTimeline';

interface Row { id: string; name: string; email: string; isActive: boolean; invitedAt: string | null; lastLoginAt: string | null; hasPassword: boolean }

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong.');
  return json.data as T;
}

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';
const day = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/**
 * On a client's page, for admins: the people at the client who can sign in to the client portal and see this client's
 * dashboards. A new login has no password; the person chooses one through the invite email.
 */
export function ClientPortalUsers({ clientId, clientName }: { clientId: string; clientName: string }) {
  const qc = useQueryClient();
  const key = ['clients', clientId, 'portal-users'];
  const base = `/api/clients/${clientId}/portal-users`;
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => call<Row[]>(base) });
  const done = () => qc.invalidateQueries({ queryKey: key });
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', sendInvite: false });

  const add = useMutation({
    mutationFn: () => call<{ invited: boolean; inviteError: string | null }>(base, 'POST', f),
    onSuccess: (r) => {
      done(); setAdding(false); setF({ name: '', email: '', sendInvite: false });
      if (r.inviteError) toast.error(r.inviteError); else toast.success(r.invited ? 'Login added and invite sent.' : 'Login added. Send the invite when you are ready.');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const patch = useMutation({
    mutationFn: (v: { id: string; body: { isActive?: boolean; sendInvite?: true } }) => call<unknown>(`${base}/${v.id}`, 'PATCH', v.body),
    onSuccess: (_d, v) => { done(); toast.success(v.body.sendInvite ? 'Invite sent.' : 'Saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5" /> Client portal logins
        </p>
        <div className="flex items-center gap-3">
          <a href={`/client?as=${encodeURIComponent(clientId)}`} target="_blank" rel="noopener" className="flex items-center gap-1 text-sm text-brand hover:underline">
            Preview what {clientName} sees <ExternalLink className="w-3.5 h-3.5" />
          </a>
          {!adding && (
            <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover">
              <Plus className="w-3.5 h-3.5" /> Add login
            </button>
          )}
        </div>
      </div>

      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); if (f.name.trim() && f.email.trim()) add.mutate(); }} className="rounded-xl border border-brand/30 bg-brand/5 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div><label className={LABEL}>Name</label><input autoFocus value={f.name} onChange={(e) => setF((p) => ({ ...p, name: e.target.value }))} maxLength={120} className={FIELD} /></div>
          <div><label className={LABEL}>Email</label><input type="email" value={f.email} onChange={(e) => setF((p) => ({ ...p, email: e.target.value }))} maxLength={200} className={FIELD} /></div>
          <label className="sm:col-span-2 flex items-center gap-2 text-sm text-gray-600 dark:text-violet-200/70">
            <input type="checkbox" checked={f.sendInvite} onChange={(e) => setF((p) => ({ ...p, sendInvite: e.target.checked }))} />
            Email the invite now (a link to choose a password, good for 72 hours)
          </label>
          <div className="sm:col-span-2 flex justify-end gap-3">
            <button type="button" onClick={() => setAdding(false)} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
            <button type="submit" disabled={add.isPending || !f.name.trim() || !f.email.trim()} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">
              {add.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Add login
            </button>
          </div>
        </form>
      )}

      {isLoading ? <p className="text-sm text-gray-400">Loading…</p> : !data?.length ? (
        <p className="text-sm text-gray-500 dark:text-violet-200/60">Nobody at {clientName} can sign in yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-violet-900/30">
          {data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-white">{r.name} <span className="font-normal text-gray-500">· {r.email}</span></p>
                <p className="text-xs text-gray-500 dark:text-violet-200/50">
                  {!r.isActive ? 'Switched off' : r.lastLoginAt ? `Last signed in ${day(r.lastLoginAt)}` : r.hasPassword ? 'Password set, not signed in yet' : r.invitedAt ? `Invited ${day(r.invitedAt)}, password not set yet` : 'Not invited yet'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {r.isActive && (
                  <button onClick={() => { if (window.confirm(`Email ${r.email} a link to choose a password?`)) patch.mutate({ id: r.id, body: { sendInvite: true } }); }} disabled={patch.isPending} className="flex items-center gap-1 text-sm text-brand hover:underline disabled:opacity-50">
                    <Send className="w-3.5 h-3.5" /> {r.invitedAt ? 'Send invite again' : 'Send invite'}
                  </button>
                )}
                <button onClick={() => patch.mutate({ id: r.id, body: { isActive: !r.isActive } })} disabled={patch.isPending} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white disabled:opacity-50">
                  {r.isActive ? 'Switch off' : 'Switch on'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
