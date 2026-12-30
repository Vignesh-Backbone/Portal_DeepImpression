'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Lock, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { BTN, BTN_GHOST, INPUT, Modal } from '@/components/finance/ui';

export interface AgreementsAccess { allowed: boolean; canManage: boolean; owner: string; owners?: string[]; emails: string[] }

export function useAgreementsAccess() {
  return useQuery({
    queryKey: ['agreements-access'],
    queryFn: async (): Promise<AgreementsAccess> => {
      const res = await fetch('/api/agreements/access');
      const json = (await res.json().catch(() => ({}))) as { data?: AgreementsAccess };
      return json.data ?? { allowed: false, canManage: false, owner: '', emails: [] };
    },
    staleTime: 60_000,
  });
}

/** Shows the page only to people on the Agreements list. */
export function AgreementsGate({ children }: { children: React.ReactNode }) {
  const { data, isLoading } = useAgreementsAccess();
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>;
  if (!data?.allowed) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-violet-900/40 dark:bg-surface-dark-2">
        <Lock className="mx-auto h-8 w-8 text-gray-400" />
        <h2 className="mt-3 text-base font-semibold text-gray-900 dark:text-white">Agreements are private</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">Only the people Vineeth has added can open client agreements.</p>
      </div>
    );
  }
  return <>{children}</>;
}

/** The owner adds or removes the other people who may open Agreements. */
export function AccessButton() {
  const { data } = useAgreementsAccess();
  const [open, setOpen] = useState(false);
  if (!data?.allowed) return null;
  return (
    <>
      <button className={BTN_GHOST} onClick={() => setOpen(true)}><Users className="h-4 w-4" /> Who can see this ({data.emails.length + 1})</button>
      {open && <AccessModal access={data} onClose={() => setOpen(false)} />}
    </>
  );
}

function AccessModal({ access, onClose }: { access: AgreementsAccess; onClose: () => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(emails: string[], ok: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/agreements/access', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emails }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { toast.error(json.error ?? 'Could not save. Please try again.'); return; }
      toast.success(ok);
      setEmail('');
      await qc.invalidateQueries({ queryKey: ['agreements-access'] });
    } finally { setBusy(false); }
  }

  const owners = access.owners?.length ? access.owners : [access.owner];
  const add = () => {
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { toast.error('Enter a full email address.'); return; }
    if (owners.includes(e) || access.emails.includes(e)) { toast.message('Already on the list.'); return; }
    void save([...access.emails, e], `${e} can now open Agreements.`);
  };

  return (
    <Modal title="Who can see Agreements" onClose={onClose}>
      <p className="text-sm text-gray-500 dark:text-violet-300/55">
        Only these people see Agreements in the sidebar and can open, create or download them. Being an admin is not enough.
        Use the email they sign in to the portal with; someone without an account yet gets access once their account is made.
      </p>
      <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-violet-900/30 dark:border-violet-900/40">
        {owners.map((o) => (
          <li key={o} className="flex items-center justify-between px-4 py-2.5 text-sm"><span className="text-gray-900 dark:text-white">{o}</span><span className="text-xs text-gray-400">Owner</span></li>
        ))}
        {access.emails.map((e) => (
          <li key={e} className="flex items-center justify-between px-4 py-2.5 text-sm">
            <span className="text-gray-900 dark:text-white">{e}</span>
            {access.canManage && (
              <button disabled={busy} onClick={() => save(access.emails.filter((x) => x !== e), `${e} removed.`)} className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${e}`}><Trash2 className="h-4 w-4" /></button>
            )}
          </li>
        ))}
      </ul>
      {access.canManage ? (
        <div className="mt-4 flex gap-2">
          <input className={INPUT} type="email" placeholder="name@backboneindia.com" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
          <button className={BTN} disabled={busy} onClick={add}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Add</button>
        </div>
      ) : (
        <p className="mt-4 text-xs text-gray-400">Only an owner can change this list.</p>
      )}
    </Modal>
  );
}
