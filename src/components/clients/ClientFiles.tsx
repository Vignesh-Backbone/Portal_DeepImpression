'use client';

import { useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { ExternalLink, File, FileImage, FileText, FileVideo, FolderOpen, FolderPlus, Loader2, RefreshCw, Users } from 'lucide-react';
import { useClientFiles, useMakeDriveFolder, useShareClientsWithTeam } from '@/hooks/useClientProfile';
import { formatBytes } from '@/lib/taskMedia';
import type { Client } from '@/types';

function iconFor(mime: string) {
  if (mime.startsWith('image/')) return FileImage;
  if (mime.startsWith('video/')) return FileVideo;
  if (mime.includes('pdf') || mime.includes('document') || mime.includes('text')) return FileText;
  return File;
}

/** The client's Drive folder: a button to open it, and the newest files inside it. */
export function ClientFiles({ client, canManage, isAdmin }: { client: Client; canManage: boolean; isAdmin: boolean }) {
  const { data, isLoading, refetch, isFetching } = useClientFiles(client.id, !!client.driveFolderId);
  const make = useMakeDriveFolder(client.id);
  const share = useShareClientsWithTeam();
  const [shared, setShared] = useState<string | null>(null);

  if (!client.driveFolderId) {
    return (
      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-dashed border-gray-300 dark:border-violet-900/50 p-10 text-center">
        <FolderPlus className="w-9 h-9 mx-auto mb-3 text-gray-300 dark:text-violet-400/40" />
        <p className="text-sm font-medium text-gray-900 dark:text-white">This client has no Drive folder yet</p>
        <p className="text-sm text-gray-500 dark:text-violet-300/60 mt-1 max-w-md mx-auto">One folder per client keeps creatives, reports, approvals and brand files together, with the standard subfolders already made.</p>
        {canManage ? (
          <button type="button" disabled={make.isPending} onClick={() => make.mutate()} className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60">
            {make.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Create the Drive folder
          </button>
        ) : <p className="text-xs text-gray-400 mt-3">Ask an admin or the account lead to create it.</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-5 flex flex-wrap items-center gap-3">
        <FolderOpen className="w-5 h-5 text-brand" />
        <div className="flex-1 min-w-[200px]">
          <p className="text-sm font-medium text-gray-900 dark:text-white">{client.name} in Google Drive</p>
          <p className="text-xs text-gray-500 dark:text-violet-300/60">{(data?.folders ?? []).map((f) => f.name).join(' · ') || 'Creatives · Reports · Approvals · Brand assets · Contracts & invoices'}</p>
        </div>
        {data?.url && <a href={data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-sm font-medium bg-brand text-white hover:bg-brand-hover"><ExternalLink className="w-4 h-4" /> Open in Drive</a>}
        <button type="button" onClick={() => void refetch()} disabled={isFetching} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10" aria-label="Refresh the file list"><RefreshCw className={isFetching ? 'w-4 h-4 animate-spin' : 'w-4 h-4'} /></button>
      </div>

      {data?.problem && <p className="text-sm text-amber-700 dark:text-amber-400 rounded-lg bg-amber-500/10 px-3 py-2">{data.problem}</p>}

      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 overflow-hidden">
        {isLoading ? <div className="h-32 animate-pulse bg-gray-100 dark:bg-surface-dark-2" />
          : (data?.files.length ?? 0) === 0 ? <p className="p-8 text-center text-sm text-gray-500 dark:text-violet-300/60">No files yet. Drop creatives, reports and brand files into the folder and they appear here.</p>
          : (
            <ul className="divide-y divide-gray-100 dark:divide-violet-900/25">
              {data!.files.map((f) => {
                const Icon = iconFor(f.mimeType);
                return (
                  <li key={f.id}>
                    <a href={f.webViewLink ?? '#'} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.04]">
                      <Icon className="w-5 h-5 text-gray-400 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-gray-900 dark:text-white truncate">{f.name}</span>
                        <span className="block text-xs text-gray-500 dark:text-violet-300/60">{f.folder}{f.size ? ` · ${formatBytes(f.size)}` : ''}{f.modifiedTime ? ` · ${formatDistanceToNow(parseISO(f.modifiedTime), { addSuffix: true })}` : ''}</span>
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 text-gray-300 shrink-0" />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
      </div>

      {isAdmin && (
        <div className="rounded-xl border border-gray-200 dark:border-violet-900/40 p-4 flex flex-wrap items-center gap-3">
          <Users className="w-4 h-4 text-gray-400" />
          <p className="flex-1 min-w-[220px] text-xs text-gray-600 dark:text-violet-200/70">
            Everyone on the team needs access to the Clients folder in Drive before the button above opens for them. Run this once, and again after new people join.
            {shared && <span className="block mt-1 text-emerald-700 dark:text-emerald-400">{shared}</span>}
          </p>
          <button type="button" disabled={share.isPending} onClick={() => share.mutate(undefined, { onSuccess: (r) => setShared(`${r.added} added, ${r.already} already had access${r.failed.length ? `, ${r.failed.length} could not be added (${r.failed.map((x) => x.email).join(', ')})` : ''}.`) })}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/40 text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-60">
            {share.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Give the team access
          </button>
        </div>
      )}
    </div>
  );
}
