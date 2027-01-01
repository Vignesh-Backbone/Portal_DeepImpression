'use client';

/**
 * "Reconciliations": each brand's account reconciliation with a platform (POs, invoices, GRNs, payments received),
 * from the workbook kept in the brand's folder on Drive. A private brand (HAMMER) is listed only for its own people.
 */
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Lock } from 'lucide-react';

type Row = { id: string; brand: string; platform: string; period: string; saved: string; isPrivate: boolean; matched: boolean; href: string; tiles: { label: string; value: number }[]; invoices: number | null; exceptions: number | null; error?: string };
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export default function ReconciliationsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['reconciliations'],
    queryFn: async () => { const r = await fetch('/api/reconciliations'); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not load'); return j.data as Row[]; },
  });
  const rows = data ?? [];
  return (
    <div className="mx-auto max-w-5xl pb-10">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Reconciliations</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/60">
        Each brand&apos;s account with a platform: against the PO, the invoice raised, the GRN and the payment received, with deductions and what is still open.
      </p>
      {isLoading ? <p className="mt-6 text-sm text-gray-500">Loading… the first open can take up to a minute.</p>
        : error ? <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{(error as Error).message}</p>
        : !rows.length ? (
          <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-violet-200/70">
            <p className="font-medium text-gray-900 dark:text-white">No reconciliations to show yet.</p>
            <p className="mt-1">A reconciliation shows here when its workbook is saved in the brand&apos;s folder on Drive, named like <span className="font-mono text-xs">Brand_Platform_Account_Reco_Oct-Dec-2026.xlsx</span>.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {rows.map((r) => (
              <a key={r.id} href={r.href} target="_blank" rel="noopener" className="block rounded-xl border border-gray-200 bg-white p-4 hover:border-[#2B246D] dark:border-white/10 dark:bg-white/5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{r.brand} · {r.platform}</p>
                  {r.period && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-white/10 dark:text-violet-100">{r.period}</span>}
                  {r.isPrivate && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800"><Lock className="h-3 w-3" /> Private</span>}
                  {!r.matched && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">No client of this name in Desk: admins only</span>}
                  <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-[#2B246D] dark:text-violet-200">Open <ArrowUpRight className="h-3.5 w-3.5" /></span>
                </div>
                {r.error ? <p className="mt-2 text-sm text-red-700">{r.error}</p> : (
                  <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-5">
                    {r.tiles.map((t) => (
                      <div key={t.label}><dt className="text-xs text-gray-500 dark:text-violet-300/60">{t.label}</dt><dd className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{inr(t.value)}</dd></div>
                    ))}
                    {r.invoices != null && <div><dt className="text-xs text-gray-500 dark:text-violet-300/60">Invoices</dt><dd className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{r.invoices.toLocaleString('en-IN')}</dd></div>}
                    {r.exceptions != null && <div><dt className="text-xs text-gray-500 dark:text-violet-300/60">Exceptions to follow up</dt><dd className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{r.exceptions.toLocaleString('en-IN')}</dd></div>}
                  </dl>
                )}
                <p className="mt-2 text-xs text-gray-500 dark:text-violet-300/60">File saved {day(r.saved)}</p>
              </a>
            ))}
          </div>
        )}
    </div>
  );
}
