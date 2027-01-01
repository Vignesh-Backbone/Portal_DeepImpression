'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Loader2, Plus, Send, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { FIELD } from '@/components/clients/ClientTimeline';

interface Row { id: string; name: string; email: string; isActive: boolean; invitedAt: string | null; lastLoginAt: string | null; hasPassword: boolean; regions: string[] }

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong.');
  return json.data as T;
}

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';
const day = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/**
 * On a client's page, for admins and the client's KAM (and in My Brands): the people at the client who can sign in to the client portal and see this client's
 * dashboards. A new login has no password; the person chooses one through the invite email. Once invited, the same
 * invite (link and how to sign in) can be copied as text, to send on WhatsApp or by hand.
 */
export function ClientPortalUsers({ clientId, clientName, brand = false }: { clientId: string; clientName: string; /** a dashboards-only brand with no client page to preview (HAMMER) */ brand?: boolean }) {
  const qc = useQueryClient();
  const key = ['clients', clientId, 'portal-users'];
  const base = `/api/clients/${encodeURIComponent(clientId)}/portal-users`;
  const { data: got, isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch(base); const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Something went wrong.');
      return json as { data: Row[]; countries: string[] };
    },
  });
  const data = got?.data, countries = got?.countries ?? [];
  const done = () => qc.invalidateQueries({ queryKey: key });
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState<{ name: string; email: string; sendInvite: boolean; regions: string[] }>({ name: '', email: '', sendInvite: false, regions: [] });

  const add = useMutation({
    mutationFn: () => call<{ invited: boolean; inviteError: string | null }>(base, 'POST', f),
    onSuccess: (r) => {
      done(); setAdding(false); setF({ name: '', email: '', sendInvite: false, regions: [] });
      if (r.inviteError) toast.error(r.inviteError); else toast.success(r.invited ? 'Login added and invite sent.' : 'Login added. Send the invite when you are ready.');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const patch = useMutation({
    mutationFn: (v: { id: string; body: { isActive?: boolean; sendInvite?: true; regions?: string[] } }) => call<unknown>(`${base}/${v.id}`, 'PATCH', v.body),
    onSuccess: (_d, v) => { done(); toast.success(v.body.sendInvite ? 'Invite sent.' : v.body.regions ? 'Countries saved.' : 'Saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
  // the copied invite stays on screen under its row: the clipboard can refuse after the wait for the link
  const [invite, setInvite] = useState<{ id: string; message: string } | null>(null);
  const toClipboard = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success('Invite copied. Paste it into WhatsApp or an email.'); }
    catch { toast.message('The invite is ready below. Select it and copy.'); }
  };
  const copy = useMutation({
    mutationFn: (id: string) => call<{ message: string }>(`${base}/${id}`, 'PATCH', { copyInvite: true }).then((r) => ({ id, message: r.message })),
    onSuccess: (r) => { setInvite(r); void toClipboard(r.message); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5" /> {brand ? 'Brand logins' : 'Client portal logins'}
        </p>
        <div className="flex items-center gap-3">
          {!brand && <a href={`/client?as=${encodeURIComponent(clientId)}`} target="_blank" rel="noopener" className="flex items-center gap-1 text-sm text-brand hover:underline">
            Preview what {clientName} sees <ExternalLink className="w-3.5 h-3.5" />
          </a>}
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
          {countries.length > 1 && (
            <div className="sm:col-span-2">
              <span className={LABEL}>Dashboards this person sees</span>
              <div className="flex flex-wrap gap-4 text-sm text-gray-700 dark:text-violet-200/80">
                {countries.map((c) => (
                  <label key={c} className="flex items-center gap-2">
                    <input type="checkbox" checked={!f.regions.length || f.regions.includes(c)} onChange={(e) => setF((p) => {
                      const now = p.regions.length ? p.regions : countries;
                      const next = e.target.checked ? [...now, c] : now.filter((x) => x !== c);
                      return { ...p, regions: next.length === countries.length ? [] : next };
                    })} /> {c}
                  </label>
                ))}
              </div>
            </div>
          )}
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
            <li key={r.id} className="py-3">
             <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-white">{r.name} <span className="font-normal text-gray-500">· {r.email}</span>
                  {countries.length > 1 && <span className="ml-2 rounded bg-brand/10 px-1.5 py-0.5 text-[11px] font-normal text-brand">{r.regions.length ? `${r.regions.join(' · ')} only` : countries.join(' + ')}</span>}
                </p>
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
                {r.isActive && r.invitedAt && !r.hasPassword && (
                  <button onClick={() => copy.mutate(r.id)} disabled={copy.isPending} title="Copy the invite link with sign-in steps, to send it yourself" className="flex items-center gap-1 text-sm text-brand hover:underline disabled:opacity-50">
                    {copy.isPending && copy.variables === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />} Copy invite link
                  </button>
                )}
                {countries.length > 1 && (
                  <select aria-label={`Dashboards ${r.name} sees`} value={r.regions.length === 1 ? r.regions[0] : ''} disabled={patch.isPending}
                    onChange={(e) => patch.mutate({ id: r.id, body: { regions: e.target.value ? [e.target.value] : countries } })}
                    className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-violet-200">
                    <option value="">{countries.join(' + ')}</option>
                    {countries.map((c) => <option key={c} value={c}>{c} only</option>)}
                  </select>
                )}
                <button onClick={() => patch.mutate({ id: r.id, body: { isActive: !r.isActive } })} disabled={patch.isPending} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white disabled:opacity-50">
                  {r.isActive ? 'Switch off' : 'Switch on'}
                </button>
              </div>
             </div>
              {invite?.id === r.id && (
                <div className="mt-3 rounded-xl border border-brand/30 bg-brand/5 p-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="text-xs text-gray-600 dark:text-violet-200/70">Invite for {r.name}. Send it only to them: whoever opens the link chooses the password. Good for 72 hours.</p>
                    <button onClick={() => setInvite(null)} aria-label="Close" className="text-gray-400 hover:text-gray-700 dark:hover:text-white"><X className="w-4 h-4" /></button>
                  </div>
                  <textarea readOnly value={invite.message} rows={9} onFocus={(e) => e.currentTarget.select()} className={`${FIELD} font-mono text-xs`} />
                  <div className="mt-2 flex justify-end">
                    <button onClick={() => toClipboard(invite.message)} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover">
                      <Copy className="w-3.5 h-3.5" /> Copy again
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
