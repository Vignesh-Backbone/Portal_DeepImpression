'use client';

import { ExternalLink, FolderOpen, Hash, Store } from 'lucide-react';
import { dataSourceOf, modelLabel, readAccounts } from '@/lib/clientAccounts';
import type { Client } from '@/types';

/** The brand's seller/vendor accounts per market, the platforms it is live on, where the data comes from, and its Slack channel. */
export function ClientAccounts({ client }: { client: Client }) {
  const accounts = readAccounts(client.accounts);
  if (!accounts.length && !client.slackChannelName && !client.kamName) return null;

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5 mr-auto">
          <Store className="w-3.5 h-3.5" /> Accounts and platforms
        </p>
        {client.kamName && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700 dark:bg-white/5 dark:text-violet-200">KAM: {client.kamName}</span>}
        {client.slackChannelName && (
          client.slackChannelUrl
            ? <a href={client.slackChannelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand hover:underline dark:bg-violet-900/30 dark:text-violet-300"><Hash className="h-3 w-3" />{client.slackChannelName}</a>
            : <span className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand dark:bg-violet-900/30 dark:text-violet-300"><Hash className="h-3 w-3" />{client.slackChannelName}</span>
        )}
      </div>

      <div className="space-y-3">
        {accounts.map((a, i) => (
          <div key={i} className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 dark:border-violet-900/40 dark:bg-surface-dark-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-brand-light px-1.5 py-0.5 text-[11px] font-semibold text-brand dark:bg-violet-900/30 dark:text-violet-300">{a.market}</span>
              <span className="text-sm font-medium text-gray-900 dark:text-white">{a.legalName || 'Legal name not recorded'}</span>
              {a.driveFolderId && (
                <a href={`https://drive.google.com/drive/folders/${a.driveFolderId}`} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                  <FolderOpen className="h-3.5 w-3.5" /> Input folder <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {a.platforms.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {a.platforms.map((p, j) => (
                  <li key={j} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-100">
                    <span className="font-medium">{p.name}</span>
                    {modelLabel(p.model) && <span className="text-gray-500 dark:text-violet-300/60"> · {modelLabel(p.model)}</span>}
                    <span className="text-gray-400 dark:text-violet-300/45"> · data: {dataSourceOf(p.name)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
