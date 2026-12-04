'use client';

import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { useDetailsStatus } from '@/hooks/useEmployeeDetails';

/** Admin only: who still has to finish their HR details (bank, IDs, emergency contact...). */
export function DetailsProgress() {
  const { data } = useDetailsStatus(true);
  if (!data) return null;
  const pending = data.filter((d) => d.percent < 100).sort((a, b) => a.percent - b.percent);

  return (
    <div className="mb-6 rounded-xl border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 p-4">
      <div className="flex items-center gap-2 mb-1">
        <ClipboardCheck className="w-4 h-4 text-brand" />
        <p className="text-sm font-semibold text-gray-900 dark:text-white">
          {pending.length === 0 ? 'Everyone has completed their details' : `${pending.length} of ${data.length} people have incomplete details`}
        </p>
      </div>
      {pending.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {pending.map((p) => (
            <Link key={p.userId} href={`/hr/${p.userId}`} title={`Still needed: ${p.missing.join(', ')}`}
              className="flex items-center gap-2 rounded-full border border-gray-200 dark:border-violet-900/40 px-3 py-1 text-xs text-gray-700 dark:text-violet-200/70 hover:border-violet-300 dark:hover:border-violet-500 transition-colors">
              {p.name}
              <span className="font-semibold tabular-nums text-gray-900 dark:text-white">{p.percent}%</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
