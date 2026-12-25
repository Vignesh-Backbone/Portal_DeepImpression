'use client';

/**
 * "Client dashboards": every client this person looks after, opened exactly as the client sees it after signing in.
 * Admins, Arun, Anju and Operations see every client; a KAM sees the clients they lead.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowUpRight, Eye } from 'lucide-react';
import { NOT_ON_DASHBOARDS_IDS } from '@/lib/internalClients';

type View = { id: string; name: string; kam: string | null; logins: number; logoUrl: string | null; dashboards: { key: string; label: string; region: string | null }[]; reports?: { id: string; title: string; versionId: string }[] };

export default function ClientDashboardsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['client-views'],
    queryFn: async () => { const r = await fetch('/api/client-views'); if (!r.ok) throw new Error('Could not load'); return (await r.json()).data as { all: boolean; clients: View[] }; },
  });
  const clients = (data?.clients ?? []).filter((c) => !NOT_ON_DASHBOARDS_IDS.has(c.id));
  return (
    <div className="mx-auto max-w-5xl pb-10">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Client dashboards</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/60">
        See each client&apos;s page exactly as they do after signing in: sales, cases, the daily work log and their wins, plus the full marketplace dashboard. Read-only.
        {data && !data.all ? ' You see the clients you are the account lead of.' : ''}
      </p>
      {isLoading ? <p className="mt-6 text-sm text-gray-500">Loading…</p> : !clients.length ? (
        <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-violet-200/70">No clients to show. You see a client here once you are its account lead.</p>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {clients.map((c) => (
            <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
              <div className="flex items-center gap-3">
                {c.logoUrl ? <img src={c.logoUrl} alt="" className="h-9 w-9 rounded-lg bg-white object-contain ring-1 ring-gray-200" /> : <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand/10 text-sm font-semibold text-brand">{c.name.slice(0, 1)}</span>}
                <div className="min-w-0 flex-1">
                  <Link href={`/clients/${c.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:underline dark:text-white">{c.name}</Link>
                  <p className="text-xs text-gray-500 dark:text-violet-300/55">{c.kam ? `KAM: ${c.kam}` : 'No account lead'} · {c.logins} client {c.logins === 1 ? 'login' : 'logins'}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`/client?as=${encodeURIComponent(c.id)}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"><Eye className="h-3.5 w-3.5" /> Client view</a>
                {c.dashboards.map((d) => (
                  <a key={d.key} href={`/api/client/dashboard/${d.key}?as=${encodeURIComponent(c.id)}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:border-brand/40 dark:border-white/10 dark:text-violet-200/80">
                    {d.region ? `${d.region} · ` : ''}{d.label} <ArrowUpRight className="h-3 w-3" />
                  </a>
                ))}
                {(c.reports ?? []).map((r) => (
                  <a key={r.id} href={`/api/client-reports/versions/${encodeURIComponent(r.versionId)}/preview`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:border-brand/40 dark:border-white/10 dark:text-violet-200/80">
                    {r.title} <ArrowUpRight className="h-3 w-3" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
