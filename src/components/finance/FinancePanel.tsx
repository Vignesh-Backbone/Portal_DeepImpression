'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CloudOff, HardDrive, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { KIND_LABEL, kindOf } from '@/lib/finance/subscriptions';
import { useDashboard, useImportLegacy } from '@/hooks/useFinance';
import { BTN, StatCard, inr } from '@/components/finance/ui';
import { LedgerTab } from '@/components/finance/LedgerTab';
import { RecurringTab } from '@/components/finance/RecurringTab';
import { PnlTab } from '@/components/finance/pnl/PnlTab';
import { useAuth } from '@/hooks/useAuth';

type Tab = 'overview' | 'ledger' | 'regular' | 'pnl';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['ledger', 'Money in & out'], ['regular', 'Regular payments'], ['pnl', 'P&L & Cashflow']];
const shortMonth = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
const niceDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Bar({ value, max, color = 'var(--color-brand, #2B246D)' }: { value: number; max: number; color?: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"><div className="h-full rounded-full" style={{ width: `${max ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0}%`, backgroundColor: color }} /></div>;
}

const CARD = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3';
const HEAD = 'mb-3 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55';

function StoreBanner({ store }: { store: { kind: 'drive' | 'dev' | 'none'; ok: boolean; reason: string | null } }) {
  if (store.kind === 'drive' && store.ok) return <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-violet-300/55"><HardDrive className="h-3.5 w-3.5 text-green-600" />Every record is saved as a file on Google Drive. This page only keeps a quick index.</p>;
  if (store.kind === 'dev') return <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800"><HardDrive className="h-3.5 w-3.5" />Test mode: files are saved on this computer, not Google Drive.</p>;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">Google Drive is not connected for Finance yet</p>
        <p className="mt-0.5 text-amber-800">{store.reason ?? 'Nothing can be saved until it is.'} Records are never kept only in the database, so adding is paused until Drive is connected.</p>
        <Link href="/settings?tab=integrations" className="mt-1 inline-block font-medium underline">Open Settings</Link>
      </div>
    </div>
  );
}

function Overview({ go }: { go: (t: Tab) => void }) {
  const { data, isLoading, error } = useDashboard();
  const legacy = useImportLegacy();
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  if (error || !data) return <p className="py-10 text-center text-sm text-gray-500">{(error as Error | null)?.message ?? 'Could not load Finance.'}</p>;

  const maxSeries = Math.max(...data.series.flatMap((s) => [s.in, s.out]), 1);
  const month = data.month;
  const monthOut = month.out.reduce((n, c) => n + c.amount, 0);
  const gst = data.fy.gst;
  const hasLegacy = data.legacy.expenses + data.legacy.recurring > 0;

  return (
    <div className="space-y-5">
      <StoreBanner store={data.store} />

      {hasLegacy && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900 dark:border-violet-900/40 dark:bg-violet-500/10 dark:text-violet-200">
          <p>{data.legacy.expenses} expense{data.legacy.expenses === 1 ? '' : 's'} and {data.legacy.recurring} subscription{data.legacy.recurring === 1 ? '' : 's'} were entered before Drive was used. Move them so they are saved as files too.</p>
          <button className={BTN} disabled={legacy.isPending || !data.store.ok} onClick={() => legacy.mutate()}>{legacy.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Move to Drive</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={`Money in · FY ${data.fy.label}`} value={inr(data.fy.in)} />
        <StatCard label={`Money out · FY ${data.fy.label}`} value={inr(data.fy.out)} />
        <StatCard label="Net this year" value={inr(data.fy.net)} tone={data.fy.net < 0 ? 'text-red-600' : 'text-green-600'} />
        <StatCard label="Fixed every month" value={inr(data.committed.monthly)} note="Regular payments, averaged" />
      </div>

      <div className={CARD}>
        <p className={HEAD}>Last 12 months</p>
        <div className="space-y-2.5">
          {data.series.map((s) => (
            <div key={s.month} className="grid grid-cols-[3rem_1fr_5.5rem] items-center gap-3 text-sm" title={`In ${inr(s.in)} · Out ${inr(s.out)}`}>
              <span className="text-gray-600 dark:text-violet-200/70">{shortMonth(s.month)}</span>
              <div className="space-y-1"><Bar value={s.in} max={maxSeries} color="#16a34a" /><Bar value={s.out} max={maxSeries} color="#ef4444" /></div>
              <span className={cn('text-right tabular-nums', s.net < 0 ? 'text-red-600' : 'text-gray-900 dark:text-white')}>{inr(s.net)}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 flex gap-4 text-xs text-gray-400"><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-600" />In</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />Out</span><span>Right: net</span></p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Spending this month</p><button className="text-xs font-medium text-brand" onClick={() => go('ledger')}>Money in & out</button></div>
          {month.out.length === 0 ? <p className="text-sm text-gray-400">Nothing spent yet this month.</p> : (
            <div className="space-y-2">{month.out.slice(0, 7).map((c) => (
              <div key={c.category} className="grid grid-cols-[9rem_1fr_5.5rem] items-center gap-3 text-sm"><span className="truncate text-gray-700 dark:text-violet-200/70">{c.category}</span><Bar value={c.amount} max={month.out[0].amount} /><span className="text-right tabular-nums text-gray-900 dark:text-white">{inr(c.amount)}</span></div>
            ))}</div>
          )}
          <p className="mt-3 border-t border-gray-100 pt-3 text-sm text-gray-500 dark:border-violet-900/30">In {inr(month.in)} · Out {inr(monthOut)} · <span className={month.net < 0 ? 'text-red-600' : 'text-green-600'}>Net {inr(month.net)}</span></p>
        </div>

        <div className={CARD}>
          <div className="mb-3 flex items-center justify-between"><p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Due in the next 30 days</p><button className="text-xs font-medium text-brand" onClick={() => go('regular')}>Regular payments</button></div>
          {data.upcoming.length === 0 ? <p className="text-sm text-gray-400">Nothing due.</p> : (
            <ul className="space-y-2">{data.upcoming.map((r) => (
              <li key={`${r.subscriptionId}${r.date}`} className="flex items-center justify-between text-sm"><span className="text-gray-900 dark:text-white">{r.name} <span className="text-xs text-gray-400">{KIND_LABEL[kindOf(r.kind)]}</span></span><span className="text-gray-500">{niceDay(r.date)} · <span className="tabular-nums text-gray-900 dark:text-white">{inr(r.amount)}</span></span></li>
            ))}</ul>
          )}
        </div>

        <div className={CARD}>
          <p className={HEAD}>Fixed every month, by type</p>
          {data.committed.byKind.length === 0 ? <p className="text-sm text-gray-400">No regular payments yet.</p> : (
            <div className="space-y-2">{data.committed.byKind.map((k) => (
              <div key={k.kind} className="flex items-center justify-between text-sm"><span className="text-gray-700 dark:text-violet-200/70">{KIND_LABEL[kindOf(k.kind)]} <span className="text-xs text-gray-400">({k.count})</span></span><span className="tabular-nums text-gray-900 dark:text-white">{inr(k.monthly)}</span></div>
            ))}</div>
          )}
          {data.committed.emiOutstanding > 0 && <p className="mt-3 flex items-center gap-2 border-t border-gray-100 pt-3 text-sm text-gray-500 dark:border-violet-900/30"><AlertTriangle className="h-3.5 w-3.5 text-amber-500" />EMIs still to pay: <span className="font-medium tabular-nums text-gray-900 dark:text-white">{inr(data.committed.emiOutstanding)}</span></p>}
        </div>

        <div className={CARD}>
          <p className={HEAD}>GST this year</p>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-gray-700 dark:text-violet-200/70">Collected on sales</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(gst.collected)}</span></div>
            <div className="flex justify-between"><span className="text-gray-700 dark:text-violet-200/70">Paid on purchases</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(gst.paid)}</span></div>
            <div className="flex justify-between border-t border-gray-100 pt-2 font-medium dark:border-violet-900/30"><span className="text-gray-900 dark:text-white">{gst.payable >= 0 ? 'To pay' : 'Credit'}</span><span className="tabular-nums text-gray-900 dark:text-white">{inr(Math.abs(gst.payable))}</span></div>
          </div>
          <p className="mt-2 text-xs text-gray-400">Based on the GST part you enter on each entry. Invoices will fill the collected side automatically.</p>
        </div>
      </div>
    </div>
  );
}

export function FinancePanel() {
  const router = useRouter();
  const params = useSearchParams();
  const { isAdmin } = useAuth();
  const tabs = TABS.filter(([t]) => t !== 'pnl' || isAdmin); // P&L & Cashflow is company-wide money: admins only
  const raw = params?.get('tab') ?? '';
  const tab: Tab = (tabs.some(([t]) => t === raw) ? raw : 'overview') as Tab;
  const go = (t: Tab) => router.replace(`/finance?tab=${t}`);

  return (
    <div className="space-y-5">
      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-gray-100 p-1 dark:bg-surface-dark-3">
        {tabs.map(([t, label]) => (
          <button key={t} onClick={() => go(t)} className={cn('whitespace-nowrap rounded-md px-4 py-1.5 text-sm font-medium transition-colors', tab === t ? 'bg-white text-gray-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-gray-500 hover:text-gray-700')}>{label}</button>
        ))}
      </div>
      {tab === 'overview' && <Overview go={go} />}
      {tab === 'ledger' && <LedgerTab />}
      {tab === 'regular' && <RecurringTab />}
      {tab === 'pnl' && <PnlTab />}
    </div>
  );
}
