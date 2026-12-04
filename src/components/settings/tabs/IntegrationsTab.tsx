'use client';

import { EmailCard } from '@/components/settings/EmailCard';
import { cn } from '@/lib/utils';
import { SlackCard } from '@/components/settings/SlackCard';
import { GoogleDriveCard } from '@/components/settings/GoogleDriveCard';

// ── Integrations tab (ADMIN only) ─────────────────────────────────────────────

export function IntegrationsTab() {
  return (
    <div className="space-y-4">
      <SlackCard />
      <GoogleDriveCard />
      <EmailCard />
      {[
        { name: 'Supabase',      desc: 'File storage for documents and avatars.',  status: 'Connected' },
      ].map((integration) => (
        <div key={integration.name} className="flex items-center justify-between bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{integration.name}</p>
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">{integration.desc}</p>
          </div>
          <span className={cn(
            'text-xs font-medium px-2.5 py-1 rounded-full',
            integration.status === 'Connected' || integration.status === 'Configured'
              ? 'bg-green-50 text-status-present dark:bg-green-900/20'
              : 'bg-gray-100 text-gray-500 dark:bg-surface-dark-3 dark:text-violet-300/55',
          )}>
            {integration.status}
          </span>
        </div>
      ))}
    </div>
  );
}
