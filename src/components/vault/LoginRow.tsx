'use client';

import { ChevronRight, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { lookFor } from '@/lib/vault/platforms';
import { AccessControl } from '@/components/vault/VaultAccess';
import type { CredentialMeta, MyAccess } from '@/hooks/useVault';

/** A coloured tile with the platform's mark: quick to spot in a long list. */
export function PlatformTile({ service, domain, label, size = 44 }: { service: string; domain?: string | null; label?: string | null; size?: number }) {
  const look = lookFor(service, domain, label);
  return (
    <span
      className="shrink-0 grid place-items-center rounded-xl font-bold text-white select-none"
      style={{ width: size, height: size, background: look.color, fontSize: Math.round(size * 0.36) }}
      aria-hidden
    >
      {look.mark}
    </span>
  );
}

export type VaultItem = CredentialMeta & { mine: boolean };

/**
 * One login in the list. Clicking the row opens its preview; the buttons on the right work on their own.
 * Text is deliberately larger and darker than before, so the name, what it is for and the site read at a glance.
 */
export function LoginRow({ c, access, isAdmin, onOpen, onEdit, onDelete, deleting }: {
  c: VaultItem; access?: MyAccess; isAdmin: boolean; onOpen: () => void; onEdit: () => void; onDelete: () => void; deleting: boolean;
}) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div
      role="button" tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
      className="group flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset transition-colors"
    >
      <PlatformTile service={c.service} domain={c.domain} label={c.label} />
      <div className="flex-1 min-w-[200px]">
        <p className="text-[15px] font-semibold leading-snug text-gray-900 dark:text-white">{c.service}</p>
        {c.label && <p className="text-sm leading-snug text-gray-700 dark:text-violet-100/85">{c.label}</p>}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-gray-500 dark:text-violet-300/75">
          <span>{c.domain ?? 'No website'}</span>
          {c.twoFactor && <span className="inline-flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> 2FA: {c.twoFactor}</span>}
        </p>
      </div>
      <div className="flex items-center gap-1.5" onClick={stop} onKeyDown={stop}>
        <AccessControl cred={c} access={access} isAdmin={isAdmin} />
        {(isAdmin || c.mine) && (
          <>
            <button type="button" onClick={onEdit} className="p-2 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-violet-300/70 dark:hover:text-white dark:hover:bg-white/10" title="Edit" aria-label={`Edit ${c.service}`}><Pencil className="w-4 h-4" /></button>
            <button type="button" disabled={deleting} onClick={onDelete} className="p-2 rounded-md text-gray-500 hover:text-status-absent hover:bg-gray-100 dark:text-violet-300/70 dark:hover:bg-white/10" title="Delete" aria-label={`Delete ${c.service}`}><Trash2 className="w-4 h-4" /></button>
          </>
        )}
      </div>
      <ChevronRight className={cn('w-4 h-4 shrink-0 text-gray-300 dark:text-violet-300/40 transition-transform group-hover:translate-x-0.5 hidden sm:block')} aria-hidden />
    </div>
  );
}
