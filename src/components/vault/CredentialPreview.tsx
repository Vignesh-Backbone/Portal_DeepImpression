'use client';

import { useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { ExternalLink, Globe, Pencil, ShieldCheck, Trash2, X } from 'lucide-react';
import { lookFor } from '@/lib/vault/platforms';
import { AccessControl } from '@/components/vault/VaultAccess';
import { PlatformTile, type VaultItem } from '@/components/vault/LoginRow';
import type { MyAccess } from '@/hooks/useVault';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-violet-300/60 mb-1">{label}</p>
      <div className="text-[15px] leading-snug text-gray-900 dark:text-white break-words">{children}</div>
    </div>
  );
}

/**
 * A side panel with everything about a login that is NOT secret: what it is for, the site, where 2FA goes,
 * who added it. The username and password stay behind the approval, exactly as in the list.
 */
export function CredentialPreview({ c, access, isAdmin, onClose, onEdit, onDelete }: {
  c: VaultItem; access?: MyAccess; isAdmin: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const look = lookFor(c.service, c.domain, c.label);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-label={`${c.service} login`} className="h-full w-full max-w-[440px] overflow-y-auto bg-white dark:bg-surface-dark-2 border-l border-gray-200 dark:border-violet-900/40 shadow-2xl">
        <div className="flex items-start gap-4 p-6 border-b border-gray-100 dark:border-violet-900/30">
          <PlatformTile service={c.service} domain={c.domain} label={c.label} size={56} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-500 dark:text-violet-300/70">{c.brand} · {look.group}</p>
            <h2 className="text-xl font-semibold leading-tight text-gray-900 dark:text-white break-words">{c.service}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 -m-1.5 text-gray-400 hover:text-gray-800 dark:hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-6 space-y-5">
          <Field label="What it is for">{c.label ?? <span className="text-gray-400 dark:text-violet-300/50">Not described</span>}</Field>
          <Field label="Website">
            {c.domain ? <span className="inline-flex items-center gap-1.5"><Globe className="w-4 h-4 text-gray-400" />{c.domain}</span> : <span className="text-gray-400 dark:text-violet-300/50">None</span>}
          </Field>
          <Field label="2FA codes go to">
            {c.twoFactor ? <span className="inline-flex items-start gap-1.5"><ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-green-600 dark:text-green-400" />{c.twoFactor}</span> : <span className="text-gray-400 dark:text-violet-300/50">Not noted. Ask an admin before you try to sign in.</span>}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Added by">{c.addedBy ?? 'Unknown'}</Field>
            <Field label="Added on">{format(parseISO(c.createdAt), 'd MMM yyyy')}</Field>
            {c.updatedAt !== c.createdAt && <Field label="Last changed">{format(parseISO(c.updatedAt), 'd MMM yyyy')}</Field>}
          </div>

          {c.loginUrl && (
            <a href={c.loginUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 h-10 rounded-lg border border-gray-200 dark:border-violet-900/40 text-sm font-medium text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5">
              <ExternalLink className="w-4 h-4" /> Open the login page
            </a>
          )}

          <div className="rounded-xl bg-gray-50 dark:bg-surface-dark-3 p-4 space-y-3">
            <p className="text-sm text-gray-600 dark:text-violet-200/75">
              {isAdmin ? 'The username and password are encrypted. Opening them is recorded in the audit log.' : 'The username and password are encrypted. An admin has to approve before you can open them, and you can open them once.'}
            </p>
            <div className="flex"><AccessControl cred={c} access={access} isAdmin={isAdmin} /></div>
          </div>

          {(isAdmin || c.mine) && (
            <div className="flex items-center gap-4 pt-1 text-sm">
              <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 text-gray-700 dark:text-violet-200 hover:text-brand"><Pencil className="w-4 h-4" /> Edit details</button>
              <button type="button" onClick={onDelete} className="inline-flex items-center gap-1.5 text-gray-700 dark:text-violet-200 hover:text-status-absent"><Trash2 className="w-4 h-4" /> Delete</button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
