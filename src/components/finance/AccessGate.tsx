'use client';

import { useState } from 'react';
import { Loader2, ShieldAlert, Users, UserPlus } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { FinanceModule } from '@/lib/finance/scope';
import { MODULE_LABEL } from '@/lib/finance/scope';
import { BTN, BTN_GHOST, Field, INPUT, Modal } from '@/components/finance/ui';

interface Access { sales: boolean; finance: boolean; isAdmin: boolean; isOwner: boolean; asked?: boolean; upload?: boolean }
interface Person { id: string; name: string; email: string; designation: string | null; modules: FinanceModule[]; uploadOnly?: boolean }

export function useFinanceAccess() {
  return useQuery({
    queryKey: ['finance-access'],
    queryFn: async (): Promise<Access> => {
      const res = await fetch('/api/finance/access');
      const json = await res.json().catch(() => ({})) as { data?: Access };
      return json.data ?? { sales: false, finance: false, isAdmin: false, isOwner: false };
    },
    staleTime: 60_000,
  });
}

// ── Who has access (admins only) ──────────────────────────────────────────────

function AccessManager({ module, onClose }: { module: FinanceModule; onClose: () => void }) {
  const fin = module === 'finance';
  const qc = useQueryClient();
  const { data: people = [], isLoading } = useQuery({
    queryKey: ['finance-access-people'],
    queryFn: async (): Promise<Person[]> => {
      const res = await fetch('/api/finance/access/people');
      return ((await res.json()) as { data?: Person[] }).data ?? [];
    },
  });
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<'all' | 'upload'>('all');
  const [busy, setBusy] = useState(false);
  const shown = people.filter((p) => p.modules.includes(module) || (fin && p.uploadOnly));

  async function call(method: 'POST' | 'DELETE', body: unknown, ok: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/finance/access/people', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) { toast.error(json.error ?? 'Something went wrong. Please try again.'); return; }
      toast.success(ok);
      setEmail('');
      await qc.invalidateQueries({ queryKey: ['finance-access-people'] });
    } finally { setBusy(false); }
  }

  return (
    <Modal title={`Who can use ${MODULE_LABEL[module]}`} onClose={onClose} wide>
      <div className="space-y-6">
        <p className="text-sm text-gray-600 dark:text-violet-200/70">
          {fin
            ? <>Only you and the people you add here can open Finance. Being an admin is not enough. Someone given <strong>everything</strong> sees all of it (bank, salaries and Tally) and can upload documents. Someone given <strong>uploads only</strong> can bring the documents and sees the files they uploaded, none of the pages.</>
            : <>Admins always have access and see everyone&apos;s records. Anyone you add here sees Sales Funnel in their sidebar, starts with a fresh empty one, and sees only the leads they create themselves.</>}
        </p>
        <form
          onSubmit={(e) => { e.preventDefault(); void call('POST', { email, modules: [module], ...(fin && level === 'upload' ? { uploadOnly: true } : {}) }, 'Access given'); }}
          className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-violet-900/40"
        >
          <Field label="Add a person by email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className={INPUT} required /></Field>
          <div className="flex flex-wrap items-center gap-5 text-sm text-gray-700 dark:text-violet-200/70">
            {fin ? (
              <select value={level} onChange={(e) => setLevel(e.target.value as 'all' | 'upload')} className={INPUT + ' !w-auto'} aria-label="What they get">
                <option value="all">Everything in Finance</option>
                <option value="upload">Uploads only</option>
              </select>
            ) : <span>Gives access to <strong>{MODULE_LABEL[module]}</strong></span>}
            <div className="flex-1" />
            <button type="submit" disabled={busy || !email} className={BTN}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Give access</button>
          </div>
        </form>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">{fin ? 'People with access (besides you)' : 'People with access (besides admins)'}</p>
          {isLoading ? <Loader2 className="h-5 w-5 animate-spin text-brand" /> : shown.length === 0 ? (
            <p className="text-sm text-gray-400">{fin ? 'Nobody yet. Only you can open Finance.' : 'Nobody yet. Only admins can open Sales Funnel.'}</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-violet-900/30 dark:border-violet-900/40">
              {shown.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{p.name}</p>
                    <p className="text-xs text-gray-400">{p.email}</p>
                  </div>
                  {p.modules.filter((m) => m === module).map((m) => (
                    <span key={m} className="inline-flex items-center gap-1 rounded bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                      {MODULE_LABEL[m]}
                      <button className="text-violet-400 hover:text-red-600" aria-label={`Remove ${MODULE_LABEL[m]} from ${p.name}`} onClick={() => void call('DELETE', { userId: p.id, module: m }, 'Access removed')}>×</button>
                    </span>
                  ))}
                  {fin && p.uploadOnly && (
                    <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-white/10 dark:text-violet-200/70">
                      Uploads only
                      <button className="text-gray-400 hover:text-red-600" aria-label={`Remove uploads from ${p.name}`} onClick={() => void call('DELETE', { userId: p.id, module: 'finance-upload' }, 'Access removed')}>×</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Wraps the Sales Funnel and Finance pages. Sales Funnel: admins are in, and so is anyone an admin has added by email
 * (they then see only their own records). Finance: only the owner and the people he has added.
 */
export function AccessGate({ module, children }: { module: FinanceModule; children: React.ReactNode }) {
  const { data, isLoading } = useFinanceAccess();
  const [managing, setManaging] = useState(false);

  if (isLoading) return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-brand" /></div>;
  if (!data || !data[module]) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-violet-900/40 dark:bg-surface-dark-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
        <h2 className="mt-3 text-lg font-semibold text-gray-900 dark:text-white">No access</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">You have not been given access to {MODULE_LABEL[module]}. {module === 'finance' ? 'Ask Vineeth to add you.' : 'Ask an admin to add you.'}</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-400 dark:text-violet-300/45">{module === 'finance' ? 'Only the people on the Finance list can open this.' : data.isAdmin ? 'You see everyone’s records.' : 'You see only the records you created.'}</p>
        {(module === 'finance' ? data.isOwner : data.isAdmin) && <button onClick={() => setManaging(true)} className={BTN_GHOST}><Users className="h-4 w-4" /> Access</button>}
      </div>
      {children}
      {managing && <AccessManager module={module} onClose={() => setManaging(false)} />}
    </div>
  );
}
