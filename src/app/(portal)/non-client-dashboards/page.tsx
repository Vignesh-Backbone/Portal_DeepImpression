'use client';

/**
 * "Non-client dashboards": brands Backbone only builds dashboards for (HAMMER, Bharat Roots). Like "Client
 * dashboards", with each brand's own logins managed here. A private brand is listed only for the people it names.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowUpRight, Lock, Users } from 'lucide-react';
import { ClientPortalUsers } from '@/components/clients/ClientPortalUsers';

type Brand = { key: string; name: string; logoUrl: string | null; clientId: string | null; who: string; loginsId: string; logins: number; manage: boolean; isPrivate: boolean; links: { label: string; href: string }[] };

export default function NonClientDashboardsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['non-client-views'],
    queryFn: async () => { const r = await fetch('/api/non-client-views'); if (!r.ok) throw new Error('Could not load'); return (await r.json()).data as { brands: Brand[] }; },
  });
  const [open, setOpen] = useState<string | null>(null);
  const brands = data?.brands ?? [];
  return (
    <div className="mx-auto max-w-5xl pb-10">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Non-client dashboards</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/60">
        Brands we only build dashboards for. Open a brand&apos;s dashboard, and add logins for the brand&apos;s own people: a brand login sees that brand&apos;s dashboard and nothing else in Desk.
      </p>
      {isLoading ? <p className="mt-6 text-sm text-gray-500">Loading…</p> : !brands.length ? (
        <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-violet-200/70">No brands to show.</p>
      ) : (
        <div className="mt-6 space-y-3">
          {brands.map((b) => (
            <div key={b.key} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
              <div className="flex flex-wrap items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.logoUrl ? <img src={b.logoUrl} alt="" className="h-9 w-auto max-w-[96px] rounded-lg bg-white object-contain ring-1 ring-gray-200" /> : <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand/10 text-sm font-semibold text-brand">{b.name.slice(0, 1)}</span>}
                <div className="min-w-0 flex-1">
                  {b.clientId
                    ? <Link href={`/clients/${b.clientId}`} className="block truncate text-sm font-semibold text-gray-900 hover:underline dark:text-white">{b.name}</Link>
                    : <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{b.name}</p>}
                  <p className="flex flex-wrap items-center gap-1 text-xs text-gray-500 dark:text-violet-300/55">
                    {b.isPrivate && <Lock className="h-3 w-3" aria-hidden />}{b.who} · {b.logins} brand {b.logins === 1 ? 'login' : 'logins'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {b.links.map((l, i) => (
                    <a key={l.href} href={l.href} target="_blank" rel="noopener" className={i === 0
                      ? 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:opacity-90'
                      : 'inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:border-brand hover:text-brand dark:border-white/15 dark:text-violet-100'}>
                      {l.label} <ArrowUpRight className="h-3 w-3" />
                    </a>
                  ))}
                  {b.manage && (
                    <button onClick={() => setOpen(open === b.key ? null : b.key)} aria-expanded={open === b.key} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:border-brand hover:text-brand dark:border-white/15 dark:text-violet-100">
                      <Users className="h-3.5 w-3.5" /> {open === b.key ? 'Hide brand logins' : 'Brand logins'}
                    </button>
                  )}
                </div>
              </div>
              {b.manage && open === b.key && <div className="mt-4"><ClientPortalUsers clientId={b.loginsId} clientName={b.name} brand={b.isPrivate} /></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
