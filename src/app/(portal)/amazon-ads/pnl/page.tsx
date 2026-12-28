'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import type { BrandPnl } from '@/lib/amazon/sp/view/data';
import { monthLabel } from '@/lib/amazon/sp/view/pnl';
import { money } from '@/lib/amazon/sp/view/shape';

const TH = 'px-3 py-2 text-right text-[11px] font-medium uppercase tracking-wider text-zinc-500', TD = 'px-3 py-2.5 text-right text-sm tabular-nums';
const LINK = 'inline-flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-black/[0.04] dark:border-white/10 dark:text-zinc-200';

/** Every brand's Amazon P&L on one page, for the team. The full sheet, costs and expenses are on each brand's own P&L tab. */
export default function AmazonPnlPage() {
  const router = useRouter();
  const { isAdmin, isLoading: authLoading } = useAuth();
  useEffect(() => { if (!authLoading && !isAdmin) router.replace('/dashboard'); }, [authLoading, isAdmin, router]);
  const q = useQuery({
    queryKey: ['amazon', 'seller', 'pnl'], enabled: isAdmin, staleTime: 60_000,
    queryFn: async () => { const r = await fetch('/api/amazon/sp/pnl'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Could not load'); return j.data as BrandPnl[]; },
  });
  if (authLoading || !isAdmin) return null;
  const rows = q.data ?? [], months = rows[0]?.months.map((m) => m.month) ?? [];
  const amount = (n: number | null, c: string) => (n == null ? <span className="text-amber-700">Needs costs</span> : <span className={n < 0 ? 'text-red-600' : ''}>{money(n, c) || money(0, c)}</span>);

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <PageHeader title="Amazon · P&L by brand" description="From Amazon's payout statements, read by Desk. Profit shows once every unit sold has a cost. Open a brand to see the full sheet, enter costs and expenses, or download it."
        actions={<Link href="/amazon-ads/seller" className={`${LINK} h-9 px-3 text-sm`}>Seller and vendor accounts</Link>} />
      {q.isLoading && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="size-4 animate-spin" /> Working out every brand&apos;s P&amp;L…</p>}
      {q.isError && <p className="text-sm text-red-600">Could not load the P&amp;L. Refresh the page to try again.</p>}
      {q.data && !rows.length && <Card><CardBody className="text-sm text-zinc-600">No seller account is connected to a client yet.</CardBody></Card>}
      {rows.length > 0 && (
        <Card><div className="overflow-x-auto">
          <table className="w-full min-w-[980px]">
            <thead>
              <tr className="border-b border-black/5 dark:border-white/10"><th className={`${TH} text-left`} rowSpan={2}>Brand</th>{[...months.map(monthLabel), 'Last 6 months'].map((h) => <th key={h} className={`${TH} border-l border-black/5 text-center dark:border-white/10`} colSpan={2}>{h}</th>)}<th className={TH} rowSpan={2}>&nbsp;</th></tr>
              <tr className="border-b border-black/5 dark:border-white/10">{[...months, 'total'].map((m) => [<th key={`${m}s`} className={`${TH} border-l border-black/5 dark:border-white/10`}>Sales</th>, <th key={`${m}p`} className={TH}>Profit</th>])}</tr>
            </thead>
            <tbody>{rows.map((r) => {
              const open = `/client/amazon?as=${r.clientId}&account=${r.accountId}&tab=pnl`;
              return (
                <tr key={r.accountId} className="border-b border-black/5 last:border-0 dark:border-white/10">
                  <td className="px-3 py-2.5 text-sm"><span className="font-medium text-zinc-900 dark:text-zinc-100">{r.client}</span>
                    <span className="block text-xs text-zinc-500">{r.label}{!r.hasPayouts ? ' · no payout read yet' : ''}{r.unitsNoCost > 0 ? ` · ${r.unitsNoCost.toLocaleString('en-IN')} units without a cost` : ''}{!r.adsLinked ? ' · ads account not linked' : ''}</span></td>
                  {[...r.months, r.total].map((m, i) => [<td key={`${i}s`} className={`${TD} border-l border-black/5 dark:border-white/10`}>{money(m.sales, r.currency) || money(0, r.currency)}</td>, <td key={`${i}p`} className={TD} title={`Left after Amazon and ads: ${money(m.afterAds, r.currency) || money(0, r.currency)}`}>{amount(m.profit, r.currency)}</td>])}
                  <td className="whitespace-nowrap px-3 py-2.5 text-right"><Link href={open} target="_blank" className={LINK}><ExternalLink className="size-3" /> Open</Link> <a href={`/api/client/amazon/export?as=${r.clientId}&account=${r.accountId}&kind=pnl`} className={LINK}><Download className="size-3" /> Excel</a></td>
                </tr>);
            })}</tbody>
          </table>
        </div></Card>
      )}
      <p className="text-xs text-zinc-500">Sales are product sales paid out in the month, before tax. The newest month is not complete until its last payout arrives. Where a brand&apos;s ads account is not linked, only the ads Amazon took from a payout are counted.</p>
    </div>
  );
}
