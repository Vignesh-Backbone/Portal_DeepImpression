'use client';

import { useState } from 'react';
import { Loader2, Mail, Pencil, Phone, Plus, Trash2, User as UserIcon } from 'lucide-react';
import { FIELD } from '@/components/clients/ClientTimeline';
import { useContacts, useDeleteContact, useSaveContact, type ContactRow } from '@/hooks/useClientProfile';

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';

function ContactForm({ clientId, initial, onClose }: { clientId: string; initial?: ContactRow; onClose: () => void }) {
  const save = useSaveContact(clientId, initial?.id);
  const [f, setF] = useState({ name: initial?.name ?? '', role: initial?.role ?? '', email: initial?.email ?? '', phone: initial?.phone ?? '', notes: initial?.notes ?? '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) save.mutate(f, { onSuccess: onClose }); }} className="rounded-xl border border-brand/30 bg-brand/5 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label className={LABEL}>Name</label><input autoFocus value={f.name} onChange={set('name')} maxLength={120} className={FIELD} /></div>
      <div><label className={LABEL}>Role</label><input value={f.role} onChange={set('role')} maxLength={80} placeholder="Marketing head, Accounts…" className={FIELD} /></div>
      <div><label className={LABEL}>Email</label><input type="email" value={f.email} onChange={set('email')} className={FIELD} /></div>
      <div><label className={LABEL}>Phone</label><input value={f.phone} onChange={set('phone')} maxLength={30} className={FIELD} /></div>
      <div className="sm:col-span-2"><label className={LABEL}>Notes</label><input value={f.notes} onChange={set('notes')} maxLength={500} placeholder="e.g. Approves creatives. Prefers WhatsApp." className={FIELD} /></div>
      <div className="sm:col-span-2 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
        <button type="submit" disabled={save.isPending || !f.name.trim()} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">
          {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {initial ? 'Save' : 'Add person'}
        </button>
      </div>
    </form>
  );
}

/** The other people at the client. The main contact stays in the profile details above; this is everyone else. */
export function ClientContacts({ clientId, canManage }: { clientId: string; canManage: boolean }) {
  const { data = [], isLoading } = useContacts(clientId);
  const del = useDeleteContact(clientId);
  const [editing, setEditing] = useState<string | 'new' | null>(null);

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5"><UserIcon className="w-3.5 h-3.5" /> Other people at the client {data.length > 0 && `(${data.length})`}</p>
        {canManage && editing !== 'new' && (
          <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"><Plus className="w-3.5 h-3.5" /> Add person</button>
        )}
      </div>

      {editing === 'new' && <div className="mb-3"><ContactForm clientId={clientId} onClose={() => setEditing(null)} /></div>}

      {isLoading ? (
        <div className="h-12 rounded-lg bg-gray-100 dark:bg-surface-dark-2 animate-pulse" />
      ) : data.length === 0 && editing !== 'new' ? (
        <p className="text-sm text-gray-400 dark:text-violet-300/50 italic">No one else added yet. Add the accounts person, the approver, the owner&apos;s assistant…</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-violet-900/25">
          {data.map((c) => (
            <li key={c.id} className="py-3">
              {editing === c.id ? <ContactForm clientId={clientId} initial={c} onClose={() => setEditing(null)} /> : (
                <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{c.name}{c.role && <span className="font-normal text-gray-500 dark:text-violet-300/60"> · {c.role}</span>}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-gray-600 dark:text-violet-200/75">
                      {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-brand"><Mail className="w-3.5 h-3.5" /> {c.email}</a>}
                      {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-brand"><Phone className="w-3.5 h-3.5" /> {c.phone}</a>}
                    </p>
                    {c.notes && <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">{c.notes}</p>}
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setEditing(c.id)} className="p-1.5 text-gray-400 hover:text-gray-800 dark:hover:text-white" aria-label={`Edit ${c.name}`}><Pencil className="w-4 h-4" /></button>
                      <button type="button" disabled={del.isPending} onClick={() => { if (window.confirm(`Remove ${c.name}?`)) del.mutate(c.id); }} className="p-1.5 text-gray-400 hover:text-status-absent" aria-label={`Remove ${c.name}`}><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
