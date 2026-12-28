'use client';

import { BrandLogo } from '@/components/brands/BrandLogo';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUIStore } from '@/store/useUIStore';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import type { Alert, BrandView, CommandCentreData, DayLine, Period, Totals } from '@/lib/commandCentre';
import { groupAlerts } from '@/lib/commandCentre';
import { PoTracker } from '@/components/flipkartPo/PoTracker';
import { PO_PEOPLE } from '@/lib/flipkartPo/rules';

const SYMBOL: Record<string, string> = { INR: '₹', AED: 'AED ', SAR: 'SAR ', USD: '$', GBP: '£' };
const money = (v: number | null | undefined, cur = 'INR') => (v == null ? '—' : `${v < 0 ? '−' : ''}${SYMBOL[cur] ?? ''}${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null | undefined) => (v == null ? '—' : v >= 9.99 ? 'No ad sales' : `${(v * 100).toFixed(0)}%`);
const delta = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`);
const day = (d: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—');

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-800 dark:text-gray-100';
const tone = { good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bad: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300', plain: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200' };
const Chip = ({ t, children }: { t: keyof typeof tone; children: React.ReactNode }) => <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', tone[t])}>{children}</span>;
const changeTone = (v: number | null): keyof typeof tone => (v == null ? 'plain' : v <= -0.4 ? 'bad' : v <= -0.2 ? 'warn' : 'good');

type Preset = '7d' | 'mtd' | '30d' | '60d' | 'custom';
const PRESETS: [Preset, string][] = [['7d', '7 days'], ['mtd', 'MTD'], ['30d', '30 days'], ['60d', '60 days'], ['custom', 'Custom']];
/** Short name of the period for column heads ("7d", "MTD", "1 Nov – 20 Nov"), and what it is compared with. */
const periodText = (p: Period | undefined) => !p || p.kind === 'last' ? { short: `${p?.days ?? 7}d`, long: `Last ${p?.days ?? 7} days`, against: `the ${p?.days ?? 7} days before` }
  : p.kind === 'mtd' ? { short: 'MTD', long: 'This month so far', against: 'the same days last month' }
  : { short: `${day(p.from)} – ${day(p.to)}`, long: `${day(p.from)} – ${day(p.to)}`, against: 'the same number of days before' };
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
      {groupAlerts(alerts).map((g) => (
        <div key={`${g.brand}|${g.platform}`} className={cn(card, 'border-l-4', g.level === 'critical' ? 'border-l-red-500' : 'border-l-amber-400')}>
          <div className="flex flex-wrap items-center gap-2">
            <Chip t={g.level === 'critical' ? 'bad' : 'warn'}>{g.level === 'critical' ? 'Critical' : 'Watch'}</Chip>
            <button className="inline-flex items-center gap-2 text-sm font-semibold text-violet-700 hover:underline dark:text-violet-300" onClick={() => onOpen(g.brand)}><BrandLogo name={g.brandName} size={22} />{g.brandName}</button>
            {g.platform ? <Chip t="plain">{g.platform}</Chip> : null}
            {g.items.length > 1 ? <span className="text-xs text-gray-500 dark:text-violet-300/55">{g.items.length} things flagged</span> : null}
          </div>
          {g.items.map((a) => (
            <div key={a.kind} className="mt-2">
              <div className="text-sm font-medium text-gray-900 dark:text-white">{a.title}</div>
              <div className="text-sm text-gray-600 dark:text-violet-200/70">{a.detail}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function BrandDetail({ b, period }: { b: BrandView; period: Period | undefined }) {
  const t: Totals = b.cur, c = b.currency, pt = periodText(period);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label={`Sales, ${pt.short}`} value={money(t.revenue, c)} sub={<>{delta(b.revenueChange)} on {pt.against}</>} />
        <Kpi label="Units" value={t.units.toLocaleString('en-IN')} sub={<>{delta(b.unitsChange)} on {pt.against}</>} />
        <Kpi label="Ad spend" value={money(t.adSpend, c)} sub={<>Ad sales {money(t.adSales, c)}</>} />
        <Kpi label="ACoS" value={pct(b.acos)} sub={<>TACoS {pct(b.tacos)}</>} />
        <Kpi label="Net profit" value={money(t.profit, c)} sub="Where the file gives it" />
      </div>
      <div className={card}>
        <div className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">Sales per day, all platforms</div>
        <Bars days={b.days} cur={c} />
        <div className="mt-1 flex justify-between text-xs text-gray-500 dark:text-violet-300/55"><span>{day(b.days[0]?.date)}</span><span>{day(b.days[b.days.length - 1]?.date)}</span></div>
      </div>
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <table className="w-full">
          <thead><tr>{['Platform', 'Dates', `Sales ${pt.short}`, 'Change', 'Units', 'Units change', 'Ad spend', 'ACoS'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {b.platforms.map((p) => (
              <tr key={p.platform}>
                <td className={cn(td, 'font-medium')}>{p.platform}</td><td className={td}>{p.from <= p.to ? `${day(p.from)} – ${day(p.to)}` : `No data yet (last ${day(p.lastDate)})`}</td>
                <td className={td}>{money(p.cur.revenue, c)}</td><td className={td}><Chip t={changeTone(p.revenueChange)}>{delta(p.revenueChange)}</Chip></td>
                <td className={td}>{p.cur.units}</td><td className={td}><Chip t={changeTone(p.unitsChange)}>{delta(p.unitsChange)}</Chip></td>
                <td className={td}>{money(p.cur.adSpend, c)}</td><td className={td}><Chip t={acosTone(p.acos)}>{pct(p.acos)}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <div className="px-3 pt-3 text-sm font-semibold text-gray-900 dark:text-white">Products, {pt.long.toLowerCase()}</div>
        <table className="w-full">
          <thead><tr>{['Product / SKU', 'Platform', 'Sales', 'Units', 'Units before', 'Ad spend', 'Ad sales', 'Stock'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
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
  const { role, user } = useAuth(); const isAdmin = role === 'ADMIN';
  // Marketplace POs (Flipkart Minutes, Blinkit) sit here as a section for the people who run the tracker: admins, the
  // Operations and Warehousing teams, Afaq and Waseem (canUsePos on the server). Vineeth, 23 Dec 2026: "lets keep marketplace
  // PO session in command centre and make it available for ope team". /command-centre?view=pos opens on it.
  const [view, setView] = useState<'brands' | 'pos'>('brands');
  useEffect(() => { if (new URLSearchParams(window.location.search).get('view') === 'pos') setView('pos'); }, []);
  const { data: opsTeam } = useQuery({ queryKey: ['wms-access'], enabled: !isAdmin, queryFn: async () => { const r = await fetch('/api/wms/access'); return r.ok ? !!(await r.json()).data?.allowed : false; } });
  const seesPos = isAdmin || !!opsTeam || PO_PEOPLE.includes(user?.id ?? '');
  const pos = view === 'pos' && seesPos;
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<'all' | 'critical' | 'sales' | 'acos' | 'stale'>('all');
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);   // the custom dates in use
  const [draft, setDraft] = useState({ from: '', to: '' });
  const query = preset === 'custom' && range ? `period=custom&from=${range.from}&to=${range.to}` : `period=${preset === 'custom' ? '7d' : preset}`;

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['command-centre', query], staleTime: 5 * 60_000, placeholderData: (prev) => prev,
    queryFn: async () => {
      const res = await fetch(`/api/command-centre?${query}`);
      const json = (await res.json().catch(() => ({}))) as { data?: CommandCentreData & { period?: Period; today?: string; allBrands?: boolean; account?: string | null; dashboards?: { key: string; label: string }[] }; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error ?? 'Could not load the Command Centre.');
      return json.data;
    },
  });

  const pt = periodText(data?.period);
  const starts = data?.brands.reduce((m, b) => (b.firstDate < m ? b.firstDate : m), '9999-12-31');
  const draftOk = !!draft.from && !!draft.to && draft.from <= draft.to && (Date.parse(draft.to) - Date.parse(draft.from)) / 864e5 < 184;
  const brand = useMemo(() => data?.brands.find((b) => b.slug === open) ?? null, [data, open]);
  const alerts = useMemo(() => (data?.alerts ?? []).filter((a) => only === 'all' || (only === 'critical' ? a.level === 'critical' : a.kind === only)), [data, only]);
  const count = (k: typeof only) => (data?.alerts ?? []).filter((a) => k === 'all' || (k === 'critical' ? a.level === 'critical' : a.kind === k)).length;

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-gray-900 dark:text-white">{brand ? <BrandLogo name={brand.name} size={40} /> : null}{brand ? brand.name : 'Command Centre'}</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
            {pos ? 'Marketplace purchase orders for every brand.' : brand ? `Data to ${day(brand.lastDate)}. ${pt.long} against ${pt.against}.` : `${data?.allBrands === false ? 'Your brands' : 'Every brand'}: ${pt.long.toLowerCase()} against ${pt.against}.${data?.lastRun ? ` Last morning run: ${day(data.lastRun)}.` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pos ? null : !brand ? (data?.dashboards ?? []).map((d) => <a key={d.key} className="rounded-lg bg-[#2B236C] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90" href={`/api/command-centre/dashboard/${d.key}`} target="_blank" rel="noreferrer">{d.label} ↗</a>) : brand.slug.startsWith('boat-') && data?.dashboards?.some((d) => d.key === 'boat') ? <a className="rounded-lg bg-[#2B236C] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90" href="/api/command-centre/dashboard/boat" target="_blank" rel="noreferrer">boAt full dashboard ↗</a> : null}
          {pos ? null : brand ? <><a className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5" href={`/planning?brand=${encodeURIComponent(brand.slug)}&tab=plan`}>Monthly plan</a><a className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5" href={`/planning?brand=${encodeURIComponent(brand.slug)}&tab=stock`}>Stock and PO</a></> : <a className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5" href={'/planning'}>Monthly plans</a>}
          {pos ? null : brand ? <button className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5" onClick={() => setOpen(null)}>← All brands</button> : null}
          {!pos && !brand && isAdmin ? <a className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5" href="/command-centre/pages">Dashboard pages</a> : null}
        </div>
      </div>

      {seesPos && !brand ? (
        <div className="flex gap-1 border-b border-gray-200 dark:border-white/10" role="tablist" aria-label="Command Centre sections">
          {([['brands', 'Brands'], ['pos', 'Marketplace POs']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={(pos ? 'pos' : 'brands') === k} onClick={() => setView(k)}
              className={cn('-mb-px border-b-2 px-4 py-2.5 text-sm font-medium', (pos ? 'pos' : 'brands') === k ? 'border-[#2B236C] text-[#2B236C] dark:border-violet-400 dark:text-violet-200' : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-violet-300/55 dark:hover:text-white')}>{label}</button>
          ))}
        </div>
      ) : null}

      {pos ? <PoTracker inline /> : (<>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Period">
        {PRESETS.map(([k, label]) => (
          <button key={k} aria-pressed={preset === k} onClick={() => { setPreset(k); if (k === 'custom' && !range && data?.today) setDraft({ from: `${data.today.slice(0, 8)}01`, to: data.today }); }}
            className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium', preset === k ? 'border-[#2B236C] bg-[#2B236C] text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5')}>{label}</button>
        ))}
        {preset === 'custom' ? (
          <span className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-violet-200/70">
            <input type="date" aria-label="From" value={draft.from} max={draft.to || data?.today} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1 dark:border-white/10 dark:bg-white/5" />
            to
            <input type="date" aria-label="To" value={draft.to} min={draft.from} max={data?.today} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1 dark:border-white/10 dark:bg-white/5" />
            <button disabled={!draftOk} onClick={() => setRange(draft)} className="rounded-lg bg-[#FAA41B] px-3 py-1.5 text-sm font-semibold text-[#2B236C] disabled:opacity-40">Apply</button>
            {draft.from && draft.to && !draftOk ? <span className="text-red-600 dark:text-red-400">Pick up to 6 months, start before end.</span> : !range ? <span>Pick the dates, then Apply.</span> : null}
          </span>
        ) : null}
        {isFetching && !isLoading ? <span className="text-sm text-gray-500 dark:text-violet-300/55">Updating…</span> : null}
        {starts && starts !== '9999-12-31' ? <span className="ml-auto text-xs text-gray-500 dark:text-violet-300/55">Daily data starts {day(starts)}. A change shows “—” where the earlier dates are not on file.</span> : null}
      </div>

      {isLoading ? <div className={card}>Loading…</div> : error ? <div className={cn(card, 'text-red-700 dark:text-red-300')}>{(error as Error).message}</div>
        : !data?.brands.length ? <div className={card}>No brand files found. Share each brand&apos;s Dashboard_Data folder on Google Drive with the Command Centre account{data?.account ? ` (${data.account})` : ''}.</div>
        : brand ? <BrandDetail b={brand} period={data.period} /> : (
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
                <thead><tr>{['Brand', 'Data to', `Sales ${pt.short}`, 'Change', 'Units change', 'Ad spend', 'ACoS', 'Alerts (7 days)'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                  {data.brands.map((b) => (
                    <tr key={b.slug} className="cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5" onClick={() => setOpen(b.slug)}>
                      <td className={td}><div className="flex items-center gap-2"><BrandLogo name={b.name} size={32} /><div><button className="font-semibold text-violet-700 hover:underline dark:text-violet-300">{b.name}</button><div className="text-xs text-gray-500 dark:text-violet-300/55">{b.platforms.map((p) => p.platform).join(', ')}</div></div></div></td>
                      <td className={td}>{day(b.lastDate)}</td><td className={td}>{money(b.cur.revenue, b.currency)}</td>
                      <td className={td}><Chip t={changeTone(b.revenueChange)}>{delta(b.revenueChange)}</Chip></td>
                      <td className={td}><Chip t={changeTone(b.unitsChange)}>{delta(b.unitsChange)}</Chip></td>
                      <td className={td}>{money(b.cur.adSpend, b.currency)}</td><td className={td}><Chip t={acosTone(b.acos)}>{pct(b.acos)}</Chip></td>
                      <td className={td}>{b.alerts.length ? <Chip t={b.alerts.some((a) => a.level === 'critical') ? 'bad' : 'warn'}>{b.alerts.length}</Chip> : <Chip t="good">OK</Chip>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AlertList alerts={alerts} onOpen={setOpen} />
          </>
        )}
      </>)}
    </div>
  );
}
