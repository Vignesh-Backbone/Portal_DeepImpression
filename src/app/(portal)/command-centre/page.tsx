'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUIStore } from '@/store/useUIStore';
import { cn } from '@/lib/utils';
import type { Alert, BrandView, CommandCentreData, DayLine, Totals } from '@/lib/commandCentre';

const SYMBOL: Record<string, string> = { INR: '₹', AED: 'AED ', SAR: 'SAR ', USD: '$' };
const money = (v: number | null | undefined, cur = 'INR') => (v == null ? '—' : `${v < 0 ? '−' : ''}${SYMBOL[cur] ?? ''}${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null | undefined) => (v == null ? '—' : v >= 9.99 ? 'No ad sales' : `${(v * 100).toFixed(0)}%`);
const delta = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`);
const day = (d: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—');

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-800 dark:text-violet-100';
const tone = { good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bad: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300', plain: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200' };
const Chip = ({ t, children }: { t: keyof typeof tone; children: React.ReactNode }) => <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', tone[t])}>{children}</span>;
const changeTone = (v: number | null): keyof typeof tone => (v == null ? 'plain' : v <= -0.4 ? 'bad' : v <= -0.2 ? 'warn' : 'good');
const acosTone = (v: number | null): keyof typeof tone => (v == null ? 'plain' : v > 0.45 ? 'bad' : v > 0.3 ? 'warn' : 'good');

function Bars({ days, cur }: { days: DayLine[]; cur: string }) {
  const max = Math.max(1, ...days.map((d) => d.revenue));
  return (
    <div className="flex h-36 items-end gap-1" role="img" aria-label="Sales per day">
      {days.map((d) => (
        <div key={d.date} className="group relative flex h-full flex-1 items-end" title={`${day(d.date)}: ${money(d.revenue, cur)}, ${d.units} units, ad spend ${money(d.adSpend, cur)}`}>
          <div className="w-full rounded-t bg-violet-500/80 group-hover:bg-violet-600" style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className={card}>
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55">{label}</div>
      <div className="mt-1 text-xl font-semibold text-gray-900 dark:text-white">{value}</div>
      {sub ? <div className="mt-1 text-xs text-gray-500 dark:text-violet-300/55">{sub}</div> : null}
    </div>
  );
}

function AlertList({ alerts, onOpen }: { alerts: Alert[]; onOpen: (slug: string) => void }) {
  if (!alerts.length) return <div className={cn(card, 'text-sm text-gray-500 dark:text-violet-300/55')}>Nothing flagged.</div>;
  return (
    <div className="flex flex-col gap-2">
      {alerts.map((a, i) => (
        <div key={i} className={cn(card, 'border-l-4', a.level === 'critical' ? 'border-l-red-500' : 'border-l-amber-400')}>
          <div className="flex flex-wrap items-center gap-2">
            <Chip t={a.level === 'critical' ? 'bad' : 'warn'}>{a.level === 'critical' ? 'Critical' : 'Watch'}</Chip>
            <button className="text-sm font-semibold text-violet-700 hover:underline dark:text-violet-300" onClick={() => onOpen(a.brand)}>{a.brandName}</button>
            {a.platform ? <Chip t="plain">{a.platform}</Chip> : null}
          </div>
          <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{a.title}</div>
          <div className="text-sm text-gray-600 dark:text-violet-200/70">{a.detail}</div>
        </div>
      ))}
    </div>
  );
}

function BrandDetail({ b }: { b: BrandView }) {
  const t: Totals = b.last7, c = b.currency;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Sales, 7 days" value={money(t.revenue, c)} sub={<>{delta(b.revenueChange)} on the week before</>} />
        <Kpi label="Units" value={t.units.toLocaleString('en-IN')} sub={<>{delta(b.unitsChange)} on the week before</>} />
        <Kpi label="Ad spend" value={money(t.adSpend, c)} sub={<>Ad sales {money(t.adSales, c)}</>} />
        <Kpi label="ACoS" value={pct(b.acos)} sub={<>TACoS {pct(b.tacos)}</>} />
        <Kpi label="Net profit" value={money(t.profit, c)} sub="Where the file gives it" />
      </div>
      <div className={card}>
        <div className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">Sales per day, all platforms</div>
        <Bars days={b.days} cur={c} />
        <div className="mt-1 flex justify-between text-xs text-gray-500 dark:text-violet-300/55"><span>{day(b.days[0]?.date)}</span><span>{day(b.lastDate)}</span></div>
      </div>
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <table className="w-full">
          <thead><tr>{['Platform', 'Data to', 'Sales 7d', 'Change', 'Units 7d', 'Units change', 'Ad spend', 'ACoS'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {b.platforms.map((p) => (
              <tr key={p.platform}>
                <td className={cn(td, 'font-medium')}>{p.platform}</td><td className={td}>{day(p.lastDate)}</td>
                <td className={td}>{money(p.last7.revenue, c)}</td><td className={td}><Chip t={changeTone(p.revenueChange)}>{delta(p.revenueChange)}</Chip></td>
                <td className={td}>{p.last7.units}</td><td className={td}><Chip t={changeTone(p.unitsChange)}>{delta(p.unitsChange)}</Chip></td>
                <td className={td}>{money(p.last7.adSpend, c)}</td><td className={td}><Chip t={acosTone(p.acos)}>{pct(p.acos)}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <div className="px-3 pt-3 text-sm font-semibold text-gray-900 dark:text-white">Products, last 7 days</div>
        <table className="w-full">
          <thead><tr>{['Product / SKU', 'Platform', 'Sales', 'Units', 'Units week before', 'Ad spend', 'Ad sales', 'Stock'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {b.skus.map((s) => (
              <tr key={`${s.platform}|${s.sku}`}>
                <td className={td}>{s.product}</td><td className={td}>{s.platform}</td><td className={td}>{money(s.revenue, c)}</td>
                <td className={td}>{s.units}</td><td className={td}>{s.prevUnits}</td><td className={td}>{money(s.adSpend, c)}</td><td className={td}>{money(s.adSales, c)}</td>
                <td className={td}>{s.stock ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AlertList alerts={b.alerts} onOpen={() => undefined} />
    </div>
  );
}

export default function CommandCentrePage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Command Centre'); }, [setPageTitle]);
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<'all' | 'critical' | 'sales' | 'acos' | 'stale'>('all');

  const { data, isLoading, error } = useQuery({
    queryKey: ['command-centre'], staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch('/api/command-centre');
      const json = (await res.json().catch(() => ({}))) as { data?: CommandCentreData; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error ?? 'Could not load the Command Centre.');
      return json.data;
    },
  });

  const brand = useMemo(() => data?.brands.find((b) => b.slug === open) ?? null, [data, open]);
  const alerts = useMemo(() => (data?.alerts ?? []).filter((a) => only === 'all' || (only === 'critical' ? a.level === 'critical' : a.kind === only)), [data, only]);
  const count = (k: typeof only) => (data?.alerts ?? []).filter((a) => k === 'all' || (k === 'critical' ? a.level === 'critical' : a.kind === k)).length;

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{brand ? brand.name : 'Command Centre'}</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
            {brand ? `Data to ${day(brand.lastDate)}. Last 7 days against the 7 before.` : `Every brand's last 7 days against the 7 before.${data?.lastRun ? ` Last morning run: ${day(data.lastRun)}.` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!brand ? ((data as { dashboards?: { key: string; label: string }[] } | undefined)?.dashboards ?? []).map((d) => <a key={d.key} className="rounded-lg bg-[#2B236C] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90" href={`/api/command-centre/dashboard/${d.key}`} target="_blank" rel="noreferrer">{d.label} ↗</a>) : brand.slug.startsWith('boat-') ? <a className="rounded-lg bg-[#2B236C] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90" href="/api/command-centre/dashboard/boat" target="_blank" rel="noreferrer">boAt full dashboard ↗</a> : null}
          {brand ? <button className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-violet-100 dark:hover:bg-white/5" onClick={() => setOpen(null)}>← All brands</button> : null}
        </div>
      </div>

      {isLoading ? <div className={card}>Loading…</div> : error ? <div className={cn(card, 'text-red-700 dark:text-red-300')}>{(error as Error).message}</div>
        : !data?.brands.length ? <div className={card}>No brand files found. Share each brand&apos;s Dashboard_Data folder on Google Drive with the Command Centre account{(data as { account?: string } | undefined)?.account ? ` (${(data as { account?: string }).account})` : ''}.</div>
        : brand ? <BrandDetail b={brand} /> : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {([['critical', 'Critical'], ['sales', 'Sales down'], ['acos', 'ACoS high'], ['stale', 'Data missing'], ['all', 'All alerts']] as const).map(([k, label]) => (
                <button key={k} onClick={() => setOnly(k)} className={cn(card, 'text-left transition hover:border-violet-400', only === k && 'border-violet-500 ring-1 ring-violet-500')} aria-pressed={only === k}>
                  <div className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55">{label}</div>
                  <div className={cn('mt-1 text-2xl font-semibold', k === 'critical' && count(k) ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white')}>{count(k)}</div>
                </button>
              ))}
            </div>
            <div className={cn(card, 'overflow-x-auto p-0')}>
              <table className="w-full">
                <thead><tr>{['Brand', 'Data to', 'Sales 7d', 'Change', 'Units change', 'Ad spend 7d', 'ACoS', 'Alerts'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                  {data.brands.map((b) => (
                    <tr key={b.slug} className="cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5" onClick={() => setOpen(b.slug)}>
                      <td className={td}><button className="font-semibold text-violet-700 hover:underline dark:text-violet-300">{b.name}</button><div className="text-xs text-gray-500 dark:text-violet-300/55">{b.platforms.map((p) => p.platform).join(', ')}</div></td>
                      <td className={td}>{day(b.lastDate)}</td><td className={td}>{money(b.last7.revenue, b.currency)}</td>
                      <td className={td}><Chip t={changeTone(b.revenueChange)}>{delta(b.revenueChange)}</Chip></td>
                      <td className={td}><Chip t={changeTone(b.unitsChange)}>{delta(b.unitsChange)}</Chip></td>
                      <td className={td}>{money(b.last7.adSpend, b.currency)}</td><td className={td}><Chip t={acosTone(b.acos)}>{pct(b.acos)}</Chip></td>
                      <td className={td}>{b.alerts.length ? <Chip t={b.alerts.some((a) => a.level === 'critical') ? 'bad' : 'warn'}>{b.alerts.length}</Chip> : <Chip t="good">OK</Chip>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AlertList alerts={alerts} onOpen={setOpen} />
          </>
        )}
    </div>
  );
}
