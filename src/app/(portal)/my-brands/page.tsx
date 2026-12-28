'use client';

/**
 * "My Brands": the home page of a KAM. Their brands for the month so far: plan against achievement, what is going
 * wrong, highlights, what to do, stock health and the ads balance on each platform. Admins, Operations and the people
 * named in commandCentreAccess.ts see every brand, and can narrow the page to one KAM.
 *
 * One page per brand (28 Dec 2026): what was the Command Centre is two sections here, "Sales by period" (any dates
 * against the ones before) and "Marketplace POs" for the people who run that tracker. ?view=sales and ?view=pos open them.
 */
import { BrandLogo } from '@/components/brands/BrandLogo';
import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUIStore } from '@/store/useUIStore';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { ClockInStrip } from '@/components/dashboard/ClockInStrip';
import { MyTasksList } from '@/components/dashboard/MyTasksList';
import { useMyTasks } from '@/hooks/useDashboard';
import type { KamHome } from '@/lib/kamHomeData';
import type { PlanView, Signal, WalletView } from '@/lib/kamHome';
import { LOW_COVER_DAYS } from '@/lib/kamHome';
import { downloadCsv } from '@/lib/csv';
import { SkuTable, skuHead, skuRows } from '@/components/brands/SkuTable';
import { StockHealth, stockHead, stockRows } from '@/components/brands/StockHealth';
import { ProductActions } from '@/components/brands/ProductActions';
import { ForecastPanel } from '@/components/brands/ForecastPanel';
import { CasesBoard } from '@/components/cases/CasesBoard';
import { ClientPortalUsers } from '@/components/clients/ClientPortalUsers';
import { AlertsDialog, type AlertFilter } from '@/components/brands/AlertsDialog';
import { BudgetsBoard } from '@/components/budgets/BudgetsBoard';
import { SalesByPeriod } from '@/components/brands/SalesByPeriod';
import { PoTracker } from '@/components/flipkartPo/PoTracker';
import { PO_PEOPLE } from '@/lib/flipkartPo/rules';

type Brand = KamHome['brands'][number];
type Data = KamHome & { viewer: string };

const SYMBOL: Record<string, string> = { INR: '₹', AED: 'AED ', SAR: 'SAR ', USD: '$', GBP: '£' };
const money = (v: number | null | undefined, cur = 'INR') => (v == null ? '—' : `${v < 0 ? '−' : ''}${SYMBOL[cur] ?? ''}${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null | undefined) => (v == null ? '—' : v >= 9.99 ? 'No ad sales' : `${Math.round(v * 100)}%`);
const delta = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`);
const day = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—');

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55 whitespace-nowrap';
const td = 'px-3 py-2 text-sm text-gray-800 dark:text-gray-100';
const muted = 'text-xs text-gray-500 dark:text-violet-300/55';
const h2 = 'text-sm font-semibold text-gray-900 dark:text-white';
const tone = { good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bad: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300', plain: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200' };
type Tone = keyof typeof tone;
const Chip = ({ t, children }: { t: Tone; children: React.ReactNode }) => <span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', tone[t])}>{children}</span>;
const btn = 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5';
const input = 'w-28 rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-white/15 dark:bg-white/5 dark:text-white';

const PLAN_TEXT: Record<PlanView['status'], [Tone, string]> = { no_sheet: ['plain', 'No plan sheet'], not_entered: ['warn', 'Plan not entered'], ahead: ['good', 'Ahead'], on_track: ['good', 'On track'], behind: ['warn', 'Behind'], far_behind: ['bad', 'Far behind'] };
const AREA: Record<Signal['area'], string> = { sales: 'Sales', ads: 'Ads', plan: 'Plan', stock: 'Stock', wallet: 'Ads balance', data: 'Data' };
const WALLET_TEXT: Record<WalletView['state'], [Tone, string]> = { not_entered: ['warn', 'Not entered'], no_wallet: ['plain', 'Billed to card'], ok: ['good', 'Fine'], low: ['warn', 'Low'], critical: ['bad', 'Top up now'] };

/** Achieved against plan, with a mark where the month has reached. */
function PlanBar({ plan }: { plan: PlanView }) {
  if (plan.share == null) return <span className={muted}>—</span>;
  const [t] = PLAN_TEXT[plan.status], fill = t === 'bad' ? 'bg-red-500' : t === 'warn' ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="min-w-32">
      <div className="relative h-2 rounded-full bg-gray-100 dark:bg-white/10" role="img" aria-label={`${pct(plan.share)} of plan achieved, ${pct(plan.pace)} of the month gone`}>
        <div className={cn('h-2 rounded-full', fill)} style={{ width: `${Math.min(100, plan.share * 100)}%` }} />
        <div className="absolute -top-1 h-4 w-0.5 bg-gray-700 dark:bg-white" style={{ left: `${Math.min(100, plan.pace * 100)}%` }} title={`${pct(plan.pace)} of the month gone`} />
      </div>
      <div className={cn(muted, 'mt-1')}>{pct(plan.share)} of plan · month {pct(plan.pace)} gone</div>
    </div>
  );
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return <div className="flex h-6 w-20 items-end gap-px" aria-hidden>{values.map((v, i) => <div key={i} className="flex-1 rounded-sm bg-violet-400/70" style={{ height: `${Math.max(6, (v / max) * 100)}%` }} />)}</div>;
}

function SignalList({ items, empty, showAction }: { items: Signal[]; empty: string; showAction?: boolean }) {
  if (!items.length) return <div className={cn(card, muted, 'text-sm')}>{empty}</div>;
  return (
    <div className="flex flex-col gap-2">
      {items.map((s, i) => (
        <div key={i} className={cn(card, 'border-l-4', s.tone === 'bad' ? 'border-l-red-500' : s.tone === 'warn' ? 'border-l-amber-400' : 'border-l-emerald-500')}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-gray-900 dark:text-white">{s.brandName}</span>
            {s.platform ? <Chip t="plain">{s.platform}</Chip> : null}
            <Chip t={s.tone}>{AREA[s.area]}</Chip>
          </div>
          <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{showAction && s.action ? s.action : s.title}</div>
          <div className="text-sm text-gray-600 dark:text-violet-200/70">{showAction && s.action ? `${s.title}. ${s.detail}` : s.detail}</div>
        </div>
      ))}
    </div>
  );
}

function WalletEditor({ w, onSaved }: { w: WalletView; onSaved: () => void }) {
  const [balance, setBalance] = useState(''), [lowAt, setLowAt] = useState(w.lowAt == null ? '' : String(w.lowAt)), [busy, setBusy] = useState(false);
  const save = async (noWallet: boolean) => {
    setBusy(true);
    try {
      const res = await fetch('/api/my-brands/wallet', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: w.brand, platform: w.platform, noWallet, balance: noWallet ? null : balance, lowAt: lowAt === '' ? null : lowAt }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not save the balance.');
      toast.success(noWallet ? 'Marked as billed to card' : 'Balance saved'); setBalance(''); onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className={input} inputMode="decimal" placeholder="Balance now" aria-label={`Ads balance now for ${w.brandName} on ${w.platform}`} value={balance} onChange={(e) => setBalance(e.target.value)} />
      <input className={input} inputMode="decimal" placeholder="Minimum" aria-label={`Minimum balance for ${w.brandName} on ${w.platform}`} value={lowAt} onChange={(e) => setLowAt(e.target.value)} />
      <button className={btn} disabled={busy || balance.trim() === ''} onClick={() => save(false)}>Save</button>
      {w.state !== 'no_wallet' ? <button className={cn(btn, 'border-transparent text-gray-500')} disabled={busy} onClick={() => save(true)} title="Use this when the ads are billed to a card or by invoice and there is nothing to top up">No wallet</button> : null}
    </div>
  );
}

type View = 'month' | 'sales' | 'pos';
const VIEWS: [View, string][] = [['month', 'This month: plan and actions'], ['sales', 'Sales by period'], ['pos', 'Marketplace POs']];

type PanelTab = 'plan' | 'actions' | 'skus' | 'stock' | 'forecast' | 'cases' | 'logins' | 'budgets';
const PANEL_TABS: [PanelTab, string][] = [['plan', 'Plan and stock alerts'], ['actions', 'Product actions'], ['skus', 'SKU level'], ['stock', 'Inventory health'], ['forecast', 'Forecast'], ['cases', 'Cases'], ['logins', 'Brand logins'], ['budgets', 'Ad budgets']];

function BrandPanel({ b, month, onSaved, onSales }: { b: Brand; month: string; onSaved: () => void; onSales: (slug: string) => void }) {
  const [tab, setTab] = useState<PanelTab>('plan');
  return (
    <div className="bg-gray-50 p-4 dark:bg-white/[0.03]">
      <div className="mb-3 flex flex-wrap gap-1" role="tablist">
        {b.clientId ? <a href={`/client?as=${encodeURIComponent(b.clientId)}`} target="_blank" rel="noopener" className="order-last ml-auto rounded-lg px-3 py-1.5 text-sm font-medium text-[#2B246D] hover:bg-gray-100 dark:text-violet-200 dark:hover:bg-white/10">See the brand&apos;s view ↗</a> : null}
        {PANEL_TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', tab === k ? 'bg-[#2B246D] text-white dark:bg-[#7A71CF]' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10')}>{l}</button>)}
      </div>
      {tab === 'plan' ? <PlanPanel b={b} onSales={onSales} /> : tab === 'actions' ? <ProductActions brand={b.slug} name={b.name} currency={b.currency} /> : tab === 'skus' ? <SkuTable b={b} month={month} /> : tab === 'stock' ? <StockHealth b={b} month={month} onSaved={onSaved} /> : tab === 'forecast' ? <ForecastPanel b={b} onSaved={onSaved} /> : tab === 'logins' && b.clientId ? <ClientPortalUsers clientId={b.clientId} clientName={b.name} /> : tab === 'budgets' && b.clientId ? <BudgetsBoard clientId={b.clientId} /> : b.clientId ? <CasesBoard clientId={b.clientId} /> : <div className="text-sm text-gray-600 dark:text-gray-300">This brand is not linked to a client in the portal yet, so it has no cases or logins here.</div>}
    </div>
  );
}

function PlanPanel({ b, onSales }: { b: Brand; onSales: (slug: string) => void }) {
  const c = b.currency, unit = b.plan.by === 'qty' ? '' : c;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <div className={h2}>Plan against achievement, by platform</div>
        <table className="mt-2 w-full">
          <thead><tr>{['Platform', 'Plan', 'Achieved', 'Last month'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {b.plan.lines.map((l) => (
              <tr key={l.platform}><td className={cn(td, 'font-medium')}>{l.platform}</td><td className={td}>{l.planValue != null ? money(l.planValue, c) : l.planQty != null ? `${l.planQty} units` : '—'}</td><td className={td}>{money(l.value, c)} · {l.qty} units</td><td className={td}>{l.lastMonthValue ? money(l.lastMonthValue, c) : '—'}</td></tr>
            ))}
          </tbody>
        </table>
        <div className={cn(muted, 'mt-2')}>
          {b.plan.plan != null ? <>Plan {unit ? money(b.plan.plan, c) : `${b.plan.plan} units`}. At this rate the month ends near {unit ? money(b.plan.projected, c) : `${b.plan.projected ?? '—'} units`}.{b.plan.neededPerDay != null ? ` Needs ${unit ? money(b.plan.neededPerDay, c) : `${Math.ceil(b.plan.neededPerDay)} units`} a day for the ${b.plan.daysLeft} days left.` : ''}{b.plan.planAdSpend != null ? ` Ad spend ${money(b.plan.adSpend, c)} of ${money(b.plan.planAdSpend, c)} planned.` : ''}</>
            : b.plan.status === 'not_entered' ? 'Plan Qty and Plan Value are empty in the plan sheet.' : 'There is no plan sheet for this brand this month.'}
          {b.plan.sheetUrl ? <> <a className="text-violet-700 underline dark:text-violet-300" href={b.plan.sheetUrl} target="_blank" rel="noreferrer">Open the plan sheet</a></> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className={btn} onClick={() => onSales(b.slug)} title="This brand's sales for 7, 30 or 60 days or your own dates, by platform and product">Sales by period</button>
          <Link className={btn} href={`/planning?brand=${encodeURIComponent(b.slug)}&tab=plan`}>Monthly plan (SKU-wise)</Link>
          <Link className={btn} href={`/planning?brand=${encodeURIComponent(b.slug)}&tab=stock`}>Stock and PO</Link>
          {b.fullDashboard ? <a className={btn} href={`/api/command-centre/dashboard/${b.fullDashboard}`} target="_blank" rel="noreferrer">Full dashboard</a> : null}
        </div>
      </div>
      <div>
        <div className={h2}>Stock that needs attention</div>
        {b.stock.tracked === 0 ? <div className={cn(muted, 'mt-2 text-sm')}>No stock figures reach the portal for this brand yet.</div>
          : b.stock.out + b.stock.low === 0 ? <div className={cn(muted, 'mt-2 text-sm')}>All {b.stock.tracked} products with a stock figure have {LOW_COVER_DAYS} days of stock or more.</div>
          : (
            <table className="mt-2 w-full">
              <thead><tr>{['Product', 'Platform', 'Stock', 'Sold a day', 'Days left'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {b.stock.lines.filter((l) => l.state === 'out' || l.state === 'low').slice(0, 8).map((l) => (
                  <tr key={`${l.platform}|${l.sku}`}><td className={cn(td, 'max-w-56 truncate')} title={l.product}>{l.product}</td><td className={td}>{l.platform}</td><td className={td}>{l.stock}</td><td className={td}>{l.perDay.toFixed(1)}</td>
                    <td className={td}><Chip t={l.state === 'out' ? 'bad' : l.state === 'low' ? 'warn' : 'plain'}>{l.state === 'out' ? 'Out of stock' : l.coverAll == null ? 'Not selling' : `${Math.round(l.coverAll)} days`}</Chip></td></tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}

export default function MyBrandsPage() {
  const { setPageTitle } = useUIStore();
  const qc = useQueryClient();
  const [kam, setKam] = useState('all'), [open, setOpen] = useState<string | null>(null), [fresh, setFresh] = useState(0);
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['my-brands', fresh],
    queryFn: async (): Promise<Data> => { const r = await fetch(`/api/my-brands${fresh ? '?fresh=1' : ''}`), j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load your brands.'); return j.data; },
    staleTime: 5 * 60_000,
    placeholderData: (was) => was, // a refresh keeps the page (and an open pop-up) in place while it reads
  });
  const [alertsOf, setAlertsOf] = useState<{ slug: string; tone: AlertFilter } | null>(null);
  const alertBrand = alertsOf ? data?.brands.find((b) => b.slug === alertsOf.slug) : undefined;
  const tasks = useMyTasks();
  // The sections of the page. Marketplace POs (Flipkart Minutes, Blinkit) are for the people who run that tracker:
  // admins, the Operations and Warehousing teams, Afaq and Waseem (canUsePos on the server).
  const { role, user } = useAuth(); const isAdmin = role === 'ADMIN';
  const [view, setView] = useState<View>('month'), [salesOpen, setSalesOpen] = useState<string | null>(null);
  const { data: opsTeam } = useQuery({ queryKey: ['wms-access'], enabled: !isAdmin, queryFn: async () => { const r = await fetch('/api/wms/access'); return r.ok ? !!(await r.json()).data?.allowed : false; } });
  const seesPos = isAdmin || !!opsTeam || PO_PEOPLE.includes(user?.id ?? '');
  const shown: View = view === 'pos' && !seesPos ? 'month' : view;
  useEffect(() => { const q = new URLSearchParams(window.location.search), v = q.get('view'); if (v === 'sales' || v === 'pos') { setView(v); if (v === 'sales') setSalesOpen(q.get('brand')); } }, []);
  const go = (v: View) => { setView(v); window.history.replaceState(null, '', v === 'month' ? '/my-brands' : `/my-brands?view=${v}`); };
  const openSales = (slug: string) => { setSalesOpen(slug); go('sales'); window.scrollTo({ top: 0 }); };
  const openWork = (slug: string) => { go('month'); setOpen(slug); setTimeout(() => document.getElementById(`brand-${slug}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); };
  useEffect(() => { setPageTitle(data?.allBrands ? 'All Brands' : 'My Brands'); }, [setPageTitle, data?.allBrands]);

  const kams = useMemo(() => [...new Set((data?.brands ?? []).map((b) => b.kam).filter((k): k is string => !!k))].sort(), [data]);
  // A Dashboard alert links here with ?brand=<slug>: open that brand and bring it into view, once.
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    if (linked || !data) return;
    setLinked(true);
    const q = new URLSearchParams(window.location.search), slug = q.get('view') === 'sales' ? null : q.get('brand');
    if (!slug || !data.brands.some((b) => b.slug === slug)) return;
    setOpen(slug);
    setTimeout(() => document.getElementById(`brand-${slug}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }, [data, linked]);
  const brands = useMemo(() => (data?.brands ?? []).filter((b) => kam === 'all' || (kam === 'none' ? !b.kam : b.kam === kam)), [data, kam]);
  const signals = useMemo(() => brands.flatMap((b) => b.signals.filter((s) => !s.handled)), [brands]);
  const rank = { bad: 0, warn: 1, good: 2 };
  const wrong = signals.filter((s) => s.tone !== 'good').sort((a, b) => rank[a.tone] - rank[b.tone]), good = signals.filter((s) => s.tone === 'good');
  const actions = wrong.filter((s) => s.action);
  const wallets = brands.flatMap((b) => b.wallets);
  const noStock = brands.filter((b) => b.stock.tracked === 0), stockFlags = brands.flatMap((b) => b.stock.lines.filter((l) => l.state === 'out' || l.state === 'low').map((l) => ({ ...l, brand: b.name })));
  const behind = brands.filter((b) => b.plan.status === 'behind' || b.plan.status === 'far_behind').length, noPlan = brands.filter((b) => b.plan.status === 'not_entered' || b.plan.status === 'no_sheet').length;
  const lowWallets = wallets.filter((w) => w.state === 'low' || w.state === 'critical').length;
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-4 pb-10">
      <div className="empty:hidden"><ClockInStrip /></div>

      <div className={cn(card, 'flex flex-wrap items-center justify-between gap-3')}>
        <div>
          <div className="text-lg font-semibold text-gray-900 dark:text-white">{hello}{data?.viewer ? `, ${data.viewer.split(' ')[0]}` : ''}</div>
          <div className={muted}>{data ? <>{data.allBrands ? 'Every brand' : 'Your brands'}, this month so far against the same days last month. Figures up to {day(data.lastRun)}.</> : error ? 'Brands, sales and marketplace POs in one place.' : 'Loading your brands…'}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.allBrands && kams.length > 1 ? (
            <select className={cn(btn, 'pr-8')} value={kam} onChange={(e) => { setKam(e.target.value); setOpen(null); }} aria-label="Show the brands of one KAM">
              <option value="all">All KAMs</option>{kams.map((k) => <option key={k} value={k}>{k}</option>)}<option value="none">No KAM set</option>
            </select>
          ) : null}
          {data ? <>
            <button className={btn} onClick={() => downloadCsv(`brands-overall-${data.month}`, ['Brand', 'KAM', 'Currency', 'Sales this month', 'Units', 'Change on last month %', 'Plan', 'Achieved %', 'Month-end at this rate', 'Ad spend', 'Ad sales', 'ACoS %', 'Products out of stock', `Products under ${LOW_COVER_DAYS} days`, 'Forecast next month (units)', 'Forecast next month (sales)', 'Figures to'],
              brands.map((b) => [b.name, b.kam, b.currency, b.revenue, b.units, b.revenueChange == null ? null : b.revenueChange * 100, b.plan.plan, b.plan.share == null ? null : b.plan.share * 100, b.plan.projected, b.adSpend, b.adSales, b.acos == null ? null : b.acos * 100, b.stock.out, b.stock.low, b.forecast.units, b.forecast.revenue, b.lastDate]))}>Download overall</button>
            <button className={btn} onClick={() => downloadCsv(`brands-sku-${data.month}`, skuHead, brands.flatMap(skuRows))}>Download SKU level</button>
            <button className={btn} onClick={() => downloadCsv(`brands-inventory-${data.month}`, stockHead, brands.flatMap(stockRows))}>Download inventory</button>
          </> : null}
          <button className={btn} disabled={isFetching} onClick={() => setFresh((n) => n + 1)}>{isFetching ? 'Reading…' : 'Refresh'}</button>
        </div>
      </div>

      {alertsOf && alertBrand ? <AlertsDialog key={`${alertsOf.slug}${alertsOf.tone}`} b={alertBrand} start={alertsOf.tone} refreshing={isFetching} onClose={() => setAlertsOf(null)} onSaved={() => void qc.invalidateQueries({ queryKey: ['my-brands'] })} onRefresh={() => setFresh((n) => n + 1)}
        walletEditor={(w) => <WalletEditor w={w} onSaved={() => void qc.invalidateQueries({ queryKey: ['my-brands'] })} />} /> : null}
      <div className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-white/10" role="tablist" aria-label="Sections of this page">
        {VIEWS.filter(([k]) => k !== 'pos' || seesPos).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => go(k)}
            className={cn('-mb-px border-b-2 px-4 py-2.5 text-sm font-medium', shown === k ? 'border-[#2B236C] text-[#2B236C] dark:border-violet-400 dark:text-violet-200' : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-violet-300/55 dark:hover:text-white')}>{label}</button>
        ))}
      </div>

      {shown === 'pos' ? <PoTracker inline /> : null}
      {shown === 'sales' ? <SalesByPeriod open={salesOpen} onOpen={setSalesOpen} only={data && kam !== 'all' ? new Set(brands.map((b) => b.slug)) : null} onWork={openWork} isAdmin={isAdmin} /> : null}

      {shown === 'month' && error ? <div className={cn(card, 'text-sm text-red-700 dark:text-red-300')}>{(error as Error).message}</div> : null}
      {shown === 'month' && isLoading ? <div className={cn(card, muted, 'text-sm')}>Reading the brand files from Google Drive. This takes a few seconds.</div> : null}

      {shown === 'month' && data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {([['Brands', String(brands.length), 'plain'], ['Need attention', String(wrong.filter((s) => s.tone === 'bad').length), wrong.some((s) => s.tone === 'bad') ? 'bad' : 'good'], ['Behind plan', String(behind), behind ? 'warn' : 'good'], ['Plan not entered', String(noPlan), noPlan ? 'warn' : 'good'], ['Ads balance low', String(lowWallets), lowWallets ? 'bad' : 'good']] as [string, string, Tone][]).map(([label, value, t]) => (
              <div key={label} className={card}><div className={cn(muted, 'font-medium uppercase tracking-wide')}>{label}</div><div className="mt-1 flex items-center gap-2"><span className="text-xl font-semibold text-gray-900 dark:text-white">{value}</span>{t !== 'plain' && value !== '0' ? <Chip t={t}>{t === 'bad' ? 'Act today' : 'Check'}</Chip> : null}</div></div>
            ))}
          </div>

          <div className={cn(card, 'overflow-x-auto p-0')}>
            <div className="flex items-center justify-between px-4 pt-4"><div className={h2}>Brand performance and plan against achievement</div><div className={muted}>Click a brand for platforms, plan and stock. Click a number next to a name to see and update its alerts: <span className="font-medium text-red-700 dark:text-red-300">red</span> = alerts to act on today, <span className="font-medium text-amber-700 dark:text-amber-300">amber</span> = things to check</div></div>
            <table className="mt-2 w-full">
              <thead><tr>{['Brand', ...(data.allBrands ? ['KAM'] : []), 'Sales this month', 'On last month', 'Plan', 'Achieved', 'Month-end at this rate', 'Ad spend', 'ACoS', 'Last 14 days', 'Figures to'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {brands.map((b) => {
                  const [pt, ptext] = PLAN_TEXT[b.plan.status], bad = b.signals.filter((s) => s.tone === 'bad' && !s.handled).length, warn = b.signals.filter((s) => s.tone === 'warn' && !s.handled).length;
                  const number = (t: 'bad' | 'warn', n: number) => n ? <button type="button" onClick={(e) => { e.stopPropagation(); setAlertsOf({ slug: b.slug, tone: t }); }} aria-label={`${b.name}: ${n} alert${n === 1 ? '' : 's'} ${t === 'bad' ? 'to act on today' : 'to check'}`} title="See the alerts and update them" className="rounded-full hover:ring-2 hover:ring-brand/40"><Chip t={t}>{n}</Chip></button> : null;
                  return (
                    <Fragment key={b.slug}>
                      <tr id={`brand-${b.slug}`} className="scroll-mt-20 cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5" onClick={() => setOpen(open === b.slug ? null : b.slug)} aria-expanded={open === b.slug}>
                        <td className={cn(td, 'font-medium')}><div className="flex items-center gap-2"><BrandLogo name={b.name} clientId={b.clientId} /><span>{b.name}</span>{number('bad', bad)}{number('warn', warn)}</div></td>
                        {data.allBrands ? <td className={td}>{b.kam ?? <span className={muted}>Not set</span>}</td> : null}
                        <td className={td}>{money(b.revenue, b.currency)}<div className={muted}>{b.units.toLocaleString('en-IN')} units</div></td>
                        <td className={td}><Chip t={b.revenueChange == null ? 'plain' : b.revenueChange <= -0.4 ? 'bad' : b.revenueChange <= -0.2 ? 'warn' : 'good'}>{delta(b.revenueChange)}</Chip></td>
                        <td className={td}>{b.plan.plan != null ? (b.plan.by === 'qty' ? `${b.plan.plan} units` : money(b.plan.plan, b.currency)) : <Chip t={pt}>{ptext}</Chip>}{b.plan.plan != null ? <div className="mt-1"><Chip t={pt}>{ptext}</Chip></div> : null}</td>
                        <td className={td}><PlanBar plan={b.plan} /></td>
                        <td className={td}>{b.plan.by === 'qty' ? `${b.plan.projected ?? '—'} units` : money(b.plan.projected, b.currency)}{b.plan.lastMonthValue ? <div className={muted}>Last month {money(b.plan.lastMonthValue, b.currency)}</div> : null}</td>
                        <td className={td}>{money(b.adSpend, b.currency)}</td>
                        <td className={td}><Chip t={b.acos == null ? 'plain' : b.acos > 0.45 ? 'bad' : b.acos > 0.3 ? 'warn' : 'good'}>{pct(b.acos)}</Chip></td>
                        <td className={td}><Spark values={b.spark} /></td>
                        <td className={td}>{day(b.lastDate)}</td>
                      </tr>
                      {open === b.slug ? <tr><td colSpan={data.allBrands ? 11 : 10} className="p-0"><BrandPanel b={b} month={data.month} onSaved={() => qc.invalidateQueries({ queryKey: ['my-brands'] })} onSales={openSales} /></td></tr> : null}
                    </Fragment>
                  );
                })}
                {!brands.length ? <tr><td className={cn(td, muted)} colSpan={11}>No brands to show.</td></tr> : null}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2"><div className={h2}>What is going wrong ({wrong.length})</div><SignalList items={wrong} empty="Nothing is flagged on these brands today." /></div>
            <div className="flex flex-col gap-2"><div className={h2}>Highlights ({good.length})</div><SignalList items={good} empty="No standout gains yet this month." />
              <div className={cn(h2, 'mt-2')}>Your open tasks</div>
              {tasks.isLoading ? <div className={cn(card, muted, 'text-sm')}>Loading tasks…</div> : <MyTasksList tasks={tasks.data ?? []} />}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className={h2}>Action items ({actions.length})</div>
            <div className={muted}>What to do about each thing flagged above. Sales, ACoS, missing-data and low-balance alerts also arrive as tasks in Backbone Desk each morning.</div>
            <div className="grid gap-2 lg:grid-cols-2"><SignalList items={actions} empty="No actions pending from the figures." showAction /></div>
          </div>

          <div className={cn(card, 'overflow-x-auto p-0')}>
            <div className="px-4 pt-4"><div className={h2}>Ads balance by brand and platform</div>
              <div className={muted}>Type the balance you see in the ads console. The page takes off each day&apos;s ad spend after that, and flags it when under 7 days of spend is left (under 3 days: top up now) or it falls under your minimum. A low balance becomes a task the next morning.</div></div>
            <table className="mt-2 w-full">
              <thead><tr>{['Brand', 'Platform', 'Ad spend a day', 'Balance entered', 'Left now (estimate)', 'Days left', 'Status', 'Update'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {wallets.map((w) => {
                  const [t, text] = WALLET_TEXT[w.state];
                  return (
                    <tr key={`${w.brand}|${w.platform}`}>
                      <td className={cn(td, 'font-medium')}>{w.brandName}</td><td className={td}>{w.platform}</td><td className={td}>{money(w.avgDaily, w.currency)}</td>
                      <td className={td}>{w.balance == null ? '—' : money(w.balance, w.currency)}{w.updatedDay ? <div className={cn(muted, w.old && w.state !== 'no_wallet' ? 'text-amber-700 dark:text-amber-300' : '')}>{day(w.updatedDay)} by {w.updatedByName}{w.old && w.state !== 'no_wallet' ? ' · over a week old' : ''}</div> : null}</td>
                      <td className={td}>{w.estimated == null ? '—' : money(w.estimated, w.currency)}</td><td className={td}>{w.cover == null ? '—' : Math.floor(w.cover)}</td>
                      <td className={td}><Chip t={t}>{text}</Chip></td>
                      <td className={td}><WalletEditor w={w} onSaved={() => qc.invalidateQueries({ queryKey: ['my-brands'] })} /></td>
                    </tr>
                  );
                })}
                {!wallets.length ? <tr><td className={cn(td, muted)} colSpan={8}>None of these brands is spending on ads in the files.</td></tr> : null}
              </tbody>
            </table>
          </div>

          <div className={card}>
            <div className={h2}>Inventory health</div>
            <div className={cn(muted, 'mt-1')}>Days of stock = (stock in hand + in transit, appointments booked and open POs) ÷ units sold a day this month. Healthy is {LOW_COVER_DAYS} days or more. Open a brand and pick Inventory health to enter stock on the way.</div>
            {stockFlags.length ? (
              <div className="mt-2 overflow-x-auto"><table className="w-full">
                <thead><tr>{['Brand', 'Product', 'Platform', 'In hand', 'On the way', 'Sold a day', 'Days left'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                  {stockFlags.slice(0, 40).map((l) => (
                    <tr key={`${l.brand}|${l.platform}|${l.sku}`}><td className={cn(td, 'font-medium')}>{l.brand}</td><td className={cn(td, 'max-w-72 truncate')} title={l.product}>{l.product}</td><td className={td}>{l.platform}</td><td className={td}>{l.stock}</td><td className={td}>{l.inbound || '—'}</td><td className={td}>{l.perDay.toFixed(1)}</td>
                      <td className={td}><Chip t={l.state === 'out' ? 'bad' : 'warn'}>{l.state === 'out' ? 'Out of stock' : `${Math.round(l.coverAll ?? 0)} days`}</Chip></td></tr>
                  ))}
                </tbody>
              </table></div>
            ) : <div className="mt-2 text-sm text-gray-700 dark:text-gray-100">{brands.some((b) => b.stock.tracked > 0) ? `No product with a stock figure is out of stock or under ${LOW_COVER_DAYS} days.` : 'No stock figures reach the portal for these brands yet.'}</div>}
            {noStock.length ? <div className={cn(muted, 'mt-3')}>No stock figures yet for: {noStock.map((b) => b.name).join(', ')}.</div> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
