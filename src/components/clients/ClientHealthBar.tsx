'use client';

import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { AlertTriangle, Banknote, FolderOpen, FolderPlus, Loader2, Pencil } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useMakeDriveFolder, useSetHealth } from '@/hooks/useClientProfile';
import { HEALTH_LABEL, contactNudge, isHealth, type Health } from '@/lib/clientRules';
import { folderUrl } from '@/lib/clientDriveLinks';
import type { Client } from '@/types';

const TONE: Record<Health, string> = {
  GOOD: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  WATCH: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  AT_RISK: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
};
const DOT: Record<Health, string> = { GOOD: 'bg-emerald-500', WATCH: 'bg-amber-500', AT_RISK: 'bg-rose-500' };

/** Under the client's name: how it is going, when we last spoke, and the Drive and Finance shortcuts. */
export function ClientHealthBar({ client, canManage, isAdmin }: { client: Client; canManage: boolean; isAdmin: boolean }) {
  const setHealth = useSetHealth(client.id);
  const makeFolder = useMakeDriveFolder(client.id);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(client.healthNote ?? '');

  const health = isHealth(client.health) ? client.health : null;
  const last = client.lastContactAt ? new Date(client.lastContactAt) : null;
  const nudge = contactNudge(last, client.status === 'ACTIVE');

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {health ? (
          <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border', TONE[health])}>
            <span className={cn('size-2 rounded-full', DOT[health])} /> {HEALTH_LABEL[health]}{client.healthNote ? <span className="font-normal opacity-90"> · {client.healthNote}</span> : null}
          </span>
        ) : (
          <span className="text-xs text-gray-500 dark:text-violet-300/60">Health not set</span>
        )}
        {canManage && (
          <button type="button" onClick={() => { setNote(client.healthNote ?? ''); setEditing((v) => !v); }} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-brand dark:text-violet-300/70" aria-expanded={editing}>
            <Pencil className="w-3 h-3" /> Change
          </button>
        )}
        <span className="text-xs text-gray-500 dark:text-violet-300/60">
          · {last ? `Last spoke ${formatDistanceToNow(last, { addSuffix: true })}` : 'No call or meeting logged yet'}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {client.driveFolderId ? (
            <a href={folderUrl(client.driveFolderId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/40 text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5">
              <FolderOpen className="w-3.5 h-3.5" /> Open Drive folder
            </a>
          ) : canManage ? (
            <button type="button" disabled={makeFolder.isPending} onClick={() => makeFolder.mutate()} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-dashed border-gray-300 dark:border-violet-900/60 text-gray-700 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-60">
              {makeFolder.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />} Create Drive folder
            </button>
          ) : null}
          {isAdmin && (
            <Link href="/finance" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/40 text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5">
              <Banknote className="w-3.5 h-3.5" /> Finance
            </Link>
          )}
        </span>
      </div>

      {nudge && !editing && (
        <p className={cn('flex items-center gap-2 text-xs rounded-lg px-3 py-2', nudge.level === 'AT_RISK' ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {nudge.text} Log a call or meeting on the Timeline tab when you do.
        </p>
      )}

      {editing && canManage && (
        <div className="rounded-xl border border-gray-200 dark:border-violet-900/40 p-3 space-y-2">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How is it going?">
            {(['GOOD', 'WATCH', 'AT_RISK'] as Health[]).map((h) => (
              <button key={h} type="button" role="radio" aria-checked={health === h} disabled={setHealth.isPending}
                onClick={() => setHealth.mutate({ health: h, healthNote: note })}
                className={cn('h-8 px-3 rounded-full text-xs font-medium border', health === h ? TONE[h] : 'border-gray-200 dark:border-violet-900/40 text-gray-600 dark:text-violet-200/80 hover:bg-gray-50 dark:hover:bg-white/5')}>
                {HEALTH_LABEL[h]}
              </button>
            ))}
            {health && <button type="button" onClick={() => setHealth.mutate({ health: null }, { onSuccess: () => setEditing(false) })} className="h-8 px-3 text-xs text-gray-500 hover:text-status-absent">Clear</button>}
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Why? e.g. Unhappy with the last reel, call booked Thursday"
            className="w-full px-3 py-2 text-sm bg-white dark:bg-surface-dark-2 border border-gray-200 dark:border-violet-900/40 rounded-lg focus:ring-2 focus:ring-brand focus:outline-none" />
          <div className="flex justify-end gap-3 text-xs">
            <button type="button" onClick={() => setEditing(false)} className="text-gray-500">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
