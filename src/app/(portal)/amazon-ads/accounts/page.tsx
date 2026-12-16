'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format, formatDistanceToNow } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Search, Loader2, RefreshCw, AlertTriangle, ScanSearch, Unplug, ShieldCheck, Eye, EyeOff, HelpCircle, Copy, OctagonX, PlayCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useClients } from '@/hooks/useClients';
import {
  useHideAmazonAccount, useAmazonAccounts, useAmazonStatus, useDisconnectAmazon, useDiscoverAmazonAccounts, useRefreshAmazonAccount, useSetAmazonTargetAcos, useUpdateAmazonAccount,
  useAmazonChanges, useAmazonChangeSettings, useAmazonApprovers, useSetAmazonChangesPaused,
  type AmazonAccountRow,
} from '@/hooks/useAmazon';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';

const SELECT = 'h-8 w-full min-w-[9rem] rounded-md border border-black/10 bg-white px-2 text-xs text-zinc-800 focus:outline-none focus:ring-2 focus:ring-brand dark:border-white/10 dark:bg-surface-dark-3 dark:text-zinc-100';
const BTN = 'flex h-9 items-center gap-1.5 rounded-lg border border-black/10 px-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-black/[0.04] disabled:opacity-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]';
const REGION_OPTIONS = [
  { value: 'EU', label: 'India, UAE, KSA, UK, Europe (EU)' },
  { value: 'NA', label: 'US, Canada, Mexico, Brazil (NA)' },
  { value: 'FE', label: 'Japan, Australia, Singapore (FE)' },
] as const;

function brandNames(brands: unknown): string[] {
  return Array.isArray(brands) ? brands.map((b) => (b as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string' && !!n.trim()) : [];
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors', checked ? 'bg-brand' : 'bg-zinc-300 dark:bg-zinc-700')}>
      <span className={cn('pointer-events-none inline-block size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4' : 'translate-x-0')} />
    </button>
  );
}

function TargetAcos({ a }: { a: AmazonAccountRow }) {
  const save = useSetAmazonTargetAcos();
  const [value, setValue] = useState(a.targetAcos?.toString() ?? '');
  useEffect(() => { setValue(a.targetAcos?.toString() ?? ''); }, [a.targetAcos]);
  const commit = () => {
    const n = value.trim() === '' ? null : Number(value);
    if (n !== null && (!Number.isFinite(n) || n < 1 || n > 200)) { toast.error('Target ACOS is a % between 1 and 200'); setValue(a.targetAcos?.toString() ?? ''); return; }
    if (n !== a.targetAcos) save.mutate({ id: a.id, targetAcos: n });
  };
  return (
    <div className="flex items-center gap-1">
      <input
        value={value} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        inputMode="decimal" placeholder="30" title="Target ACOS (%). Claude's suggestions use it; empty = 30% placeholder."
        className="w-14 rounded-md border border-black/10 bg-transparent px-2 py-1 text-right text-xs dark:border-white/10"
      />
      <span className="text-xs text-zinc-400">%</span>
    </div>
  );
}

function Access({ a }: { a: AmazonAccountRow }) {
  if (a.canWrite === true) return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"><ShieldCheck className="size-3" /> Can change</span>;
  if (a.canWrite === false) return <span title="Linked to the Manager Account with Viewer access: Amazon refuses changes (401)." className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"><Eye className="size-3" /> Read-only</span>;
  return <span className="inline-flex items-center gap-1 rounded-full bg-zinc-500/10 px-2 py-0.5 text-[11px] font-medium text-zinc-500"><HelpCircle className="size-3" /> Not checked</span>;
}

export default function AmazonAccountsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { isAdmin, isLoading: authLoading } = useAuth();
  useEffect(() => { if (!authLoading && !isAdmin) router.replace('/dashboard'); }, [authLoading, isAdmin, router]);

  const status = useAmazonStatus();
  const accounts = useAmazonAccounts();
  const clients = useClients();
  const discover = useDiscoverAmazonAccounts();
  const disconnect = useDisconnectAmazon();
  const update = useUpdateAmazonAccount();
  const hide = useHideAmazonAccount();
  const refresh = useRefreshAmazonAccount();
  const changes = useAmazonChanges();
  const changeSettings = useAmazonChangeSettings();
  const approvers = useAmazonApprovers();
  const setPaused = useSetAmazonChangesPaused();

  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'enabled' | 'hidden'>('all');
  const [region, setRegion] = useState<'EU' | 'NA' | 'FE'>('EU');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Amazon sends the admin back here after consent: say how it went, then tidy the address bar.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const error = sp.get('amazon_error');
    if (!sp.get('amazon_connected') && !error) return;
    if (error) toast.error(error, { duration: 9000 });
    else toast.success('Amazon Ads connected. Now click Find ad accounts.');
    window.history.replaceState(null, '', window.location.pathname);
    void qc.invalidateQueries({ queryKey: ['amazon'] });
  }, [qc]);

  const clientBrands = useMemo(() => new Map((clients.data ?? []).map((c) => [c.id, brandNames(c.brands)])), [clients.data]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (accounts.data ?? [])
      .filter((a) => (show === 'hidden' ? a.hidden : !a.hidden && (show === 'all' || a.isEnabled)))
      .filter((a) => !needle || [a.name, a.profileId, a.countryCode, a.clientName ?? '', a.brand ?? ''].some((s) => s.toLowerCase().includes(needle)));
  }, [accounts.data, q, show]);

  if (authLoading || !isAdmin) return null;
  const s = status.data;
  const conn = s?.connection;
  const connected = !!conn?.connected;
  const warn = conn?.state === 'warn';

  async function run(a: AmazonAccountRow, checkWrite: boolean, days?: number) {
    setBusyId(a.id);
    try { await refresh.mutateAsync({ id: a.id, checkWrite, days }); } catch { /* toast already shown */ } finally { setBusyId(null); }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <PageHeader title="Amazon Ads · Accounts" description="Connect Backbone's Amazon Ads login, choose which accounts to track and link each one to a client." />

      {s && !s.app.configured && (
        <Card><CardBody className="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
          <p className="font-medium text-zinc-900 dark:text-white">Before connecting</p>
          <p>Add <code className="rounded bg-zinc-100 px-1 text-xs dark:bg-white/10">AMAZON_ADS_CLIENT_ID</code> and <code className="rounded bg-zinc-100 px-1 text-xs dark:bg-white/10">AMAZON_ADS_CLIENT_SECRET</code> as Production environment variables in Vercel (never in chat), then redeploy.</p>
        </CardBody></Card>
      )}

      {s && !connected && (
        <Card><CardBody className="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
          <p className="font-medium text-zinc-900 dark:text-white">Allowed Return URL</p>
          <p>In the Login with Amazon security profile of Backbone&apos;s Ads app (Web Settings → Allowed Return URLs), add exactly:</p>
          <div className="flex items-center gap-2 rounded-lg border border-black/10 bg-zinc-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
            <code className="min-w-0 flex-1 truncate text-xs">{s.app.redirectUri}</code>
            <button type="button" onClick={() => { void navigator.clipboard.writeText(s.app.redirectUri).then(() => toast.success('Return URL copied')); }} className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium dark:border-white/10"><Copy className="size-3" /> Copy</button>
          </div>
        </CardBody></Card>
      )}

      <Card>
        <CardBody className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('size-2.5 rounded-full', connected ? (warn ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-zinc-400')} />
            <p className="text-sm font-medium text-zinc-900 dark:text-white">
              {connected ? `Connected${conn?.name ? ` as ${conn.name}` : ''} · ${conn?.region}` : conn?.state === 'expired' ? 'Amazon Ads login expired' : 'Not connected'}
            </p>
            {conn?.consentAt && conn.expiresAt && (
              <span className={cn('text-xs', warn || conn.state === 'expired' ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-zinc-500')}>
                consent {format(new Date(conn.consentAt), 'd MMM yyyy')} · expires {format(new Date(conn.expiresAt), 'd MMM yyyy')}
                {warn && ` (${conn.daysLeft} days left: reconnect before then)`}
              </span>
            )}
          </div>
          {conn?.lastError && <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400"><AlertTriangle className="size-3.5" /> {conn.lastError}</p>}
          {s && connected && (
            <p className="text-xs text-zinc-500">
              {s.accounts.enabled} tracked · {s.accounts.enabled - s.accounts.mapped > 0
                ? <span className="font-medium text-amber-600 dark:text-amber-400">{s.accounts.enabled - s.accounts.mapped} not linked to a client</span> : 'all linked'}
              {s.accounts.readOnly > 0 && <> · {s.accounts.readOnly} read-only</>}
            </p>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {s?.app.configured && (
              <>
                <select aria-label="Amazon region to sign in to" value={region} onChange={(e) => setRegion(e.target.value as typeof region)} className={cn(SELECT, 'h-9 w-auto')}>
                  {REGION_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <a href={`/api/amazon/oauth/start?region=${region}`} className={connected ? BTN : 'flex h-9 items-center rounded-lg bg-[#FF9900] px-3.5 text-sm font-medium text-zinc-900 transition-opacity hover:opacity-90'}>
                  {connected ? 'Reconnect' : 'Connect Amazon Ads'}
                </a>
              </>
            )}
            {conn?.consentAt && (
              <button onClick={() => { if (window.confirm('Disconnect Amazon Ads? Syncing stops until you connect again. Accounts and links are kept.')) disconnect.mutate(); }}
                disabled={disconnect.isPending} className={BTN}><Unplug className="size-4" /> Disconnect</button>
            )}
            <button onClick={() => discover.mutate()} disabled={!connected || discover.isPending}
              className="flex h-9 items-center gap-2 rounded-lg bg-brand px-3.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-50">
              {discover.isPending ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />} Find ad accounts
            </button>
          </div>
        </CardBody>
      </Card>

      {(connected || (accounts.data?.length ?? 0) > 0) && (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-black/10 p-4 dark:border-white/10">
            <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, countries, clients…"
                className="h-9 w-full rounded-lg border border-black/10 bg-transparent pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand dark:border-white/10" />
            </div>
            <div className="flex gap-1 rounded-lg bg-black/[0.05] p-1 dark:bg-white/[0.07]">
              {(['all', 'enabled', 'hidden'] as const).map((k) => (
                <button key={k} onClick={() => setShow(k)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium transition-colors', show === k ? 'bg-white text-zinc-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-zinc-500')}>{k === 'all' ? 'All' : k === 'enabled' ? 'Tracked' : `Hidden (${(accounts.data ?? []).filter((a) => a.hidden).length})`}</button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-sm">
              <thead className="text-xs text-zinc-500">
                <tr className="border-b border-black/10 dark:border-white/10">
                  <th className="px-4 py-2.5 text-left font-medium">Ad account</th>
                  <th className="px-3 py-2.5 text-center font-medium">Track</th>
                  <th className="px-3 py-2.5 text-left font-medium">Client</th>
                  <th className="px-3 py-2.5 text-left font-medium">Brand</th>
                  <th className="px-3 py-2.5 text-left font-medium">Access</th>
                  <th className="px-3 py-2.5 text-left font-medium">Target ACOS</th>
                  <th className="px-3 py-2.5 text-center font-medium" title="Desk may change this account (after a preview and an approver's yes)">Changes</th>
                  <th className="px-3 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/5">
                {accounts.isLoading && Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}><td colSpan={9} className="px-4 py-3"><div className="h-5 animate-pulse rounded bg-black/5 dark:bg-white/10" /></td></tr>
                ))}
                {!accounts.isLoading && list.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-12 text-center text-sm text-zinc-500">
                    {(accounts.data ?? []).length === 0 ? 'No ad accounts yet. Click “Find ad accounts” to ask Amazon what this login can see.' : 'Nothing matches your filters.'}
                  </td></tr>
                )}
                {list.map((a) => {
                  const brands = a.clientId ? clientBrands.get(a.clientId) ?? [] : [];
                  return (
                    <tr key={a.id} className={cn(!a.isEnabled && 'opacity-80')}>
                      <td className="max-w-[18rem] px-4 py-3">
                        <p className="truncate font-medium text-zinc-900 dark:text-white">{a.name}</p>
                        <p className="truncate text-xs text-zinc-500">{a.countryCode} · {a.currency} · {a.accountType} · {a.profileId}</p>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <Switch checked={a.isEnabled} label={`Track ${a.name}`} onChange={(v) => update.mutate({ id: a.id, isEnabled: v })} />
                      </td>
                      <td className="px-3 py-3">
                        <select aria-label={`Client for ${a.name}`} className={SELECT} value={a.clientId ?? ''} onChange={(e) => update.mutate({ id: a.id, clientId: e.target.value || null })}>
                          <option value="">Not linked</option>
                          {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        {brands.length > 0 ? (
                          <select aria-label={`Brand for ${a.name}`} className={SELECT} value={a.brand ?? ''} onChange={(e) => update.mutate({ id: a.id, brand: e.target.value || null })}>
                            <option value="">Whole client</option>
                            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
                          </select>
                        ) : <span className="text-xs text-zinc-400">{a.clientId ? 'Whole client' : '-'}</span>}
                      </td>
                      <td className="px-3 py-3"><Access a={a} /></td>
                      <td className="px-3 py-3"><TargetAcos a={a} /></td>
                      <td className="px-3 py-3 text-center">
                        {a.canWrite === false || !a.clientId
                          ? <span className="text-xs text-zinc-400" title={a.canWrite === false ? 'Read-only (Viewer) access on Amazon' : 'Link a client first'}>-</span>
                          : <Switch checked={a.changesEnabled} label={`Allow changes on ${a.name}`} onChange={(v) => update.mutate({ id: a.id, changesEnabled: v })} />}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {a.lastSyncError
                          ? <span className="flex max-w-[15rem] items-start gap-1.5 text-rose-600 dark:text-rose-400" title={a.lastSyncError}><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span className="line-clamp-2">{a.lastSyncError}</span></span>
                          : a.lastSyncedAt ? <span className="text-zinc-500">Data from {a.syncedFrom} · synced {formatDistanceToNow(new Date(a.lastSyncedAt), { addSuffix: true })}</span>
                          : a.lastSeenAt ? <span className="text-zinc-500">Seen {formatDistanceToNow(new Date(a.lastSeenAt), { addSuffix: true })}</span> : <span className="text-zinc-400">-</span>}
                        {a.reportsWaiting > 0 && <span className="mt-0.5 flex items-center gap-1 text-zinc-400"><Loader2 className="size-3 animate-spin" /> {a.reportsWaiting} report{a.reportsWaiting === 1 ? '' : 's'} on the way</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {busyId === a.id ? <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500"><Loader2 className="size-3.5 animate-spin" /> Working…</span> : (
                          <div className="inline-flex gap-1.5">
                            <button disabled={!connected} onClick={() => run(a, false)} title="Re-read this account's details from Amazon" className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-black/[0.04] disabled:opacity-40 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"><RefreshCw className="size-3" /> Refresh</button>
                            <button disabled={!connected || !a.isEnabled} onClick={() => run(a, false, 7)} title="Pull the last 7 days of reports again" className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-black/[0.04] disabled:opacity-40 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]">7d</button>
                            <button disabled={!connected} onClick={() => run(a, true)} title="Test whether Desk may change this account: re-saves one Sponsored Products campaign with the state it already has (nothing changes)" className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-black/[0.04] disabled:opacity-40 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"><ShieldCheck className="size-3" /> Check access</button>
                            {!a.isEnabled && <button disabled={hide.isPending} onClick={() => hide.mutate({ id: a.id, hidden: !a.hidden })} title={a.hidden ? 'Put this account back on the list' : 'Take this account off the list; it stays off when accounts are found again'} className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-black/[0.04] disabled:opacity-40 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"><EyeOff className="size-3" /> {a.hidden ? 'Show' : 'Hide'}</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-black/10 px-4 py-3 text-xs text-zinc-500 dark:border-white/10">
            Linking is always your choice: nothing is matched by name. New accounts arrive switched off; switching one on pulls its history (90 days Sponsored Products, 60 Brands and Display), then fresh numbers every morning. Only tracked accounts linked to a client are shown to the team, and each person sees only the clients they may see.
          </p>
        </Card>
      )}

      <ChangesCard
        paused={!!changeSettings.data?.paused} blocked={changeSettings.data?.blocked ?? null}
        busy={setPaused.isPending}
        onToggle={() => {
          if (changeSettings.data?.paused) { setPaused.mutate({ paused: false }); return; }
          const reason = window.prompt('Pause every Amazon change made through Desk? Undo keeps working. Reason (optional):');
          if (reason !== null) setPaused.mutate({ paused: true, reason: reason || undefined });
        }}
        rows={changes.data ?? []}
        approvers={(approvers.data ?? []).map((c) => ({ client: (clients.data ?? []).find((x) => x.id === c.clientId)?.name ?? c.clientId, names: c.approvers.map((p) => p.name ?? '?') }))}
      />
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  APPLIED: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', PARTIAL: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  FAILED: 'bg-rose-500/10 text-rose-600 dark:text-rose-400', UNDONE: 'bg-zinc-500/10 text-zinc-500', UNDO_PARTIAL: 'bg-amber-500/10 text-amber-600',
  PREVIEW: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
};

function ChangesCard({ paused, blocked, busy, onToggle, rows, approvers }: {
  paused: boolean; blocked: string | null; busy: boolean; onToggle: () => void;
  rows: { changeId: string; accountName?: string; status: string; summary: string; createdAt: string; appliedAt: string | null; error: string | null }[];
  approvers: { client: string; names: string[] }[];
}) {
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 px-4 py-3 dark:border-white/10">
        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">Changes made through Desk</p>
          <p className="text-xs text-zinc-500">
            {blocked ?? 'Allowed on accounts with Changes on. Claude previews every change; only the client\'s approvers can apply or undo it.'}
          </p>
        </div>
        <button onClick={onToggle} disabled={busy} className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50', paused ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700')}>
          {paused ? <><PlayCircle className="size-3.5" /> Allow changes again</> : <><OctagonX className="size-3.5" /> Pause all changes</>}
        </button>
      </div>
      <div className="border-b border-black/10 px-4 py-2.5 text-xs text-zinc-500 dark:border-white/10">
        <span className="font-medium text-zinc-700 dark:text-zinc-300">Approvers: </span>
        {approvers.length ? approvers.map((a) => `${a.client} (${a.names.join(', ')})`).join(' · ') : 'none yet. Ask Claude: "set the Amazon approvers for <client> to <people>".'}
      </div>
      {rows.length === 0 ? <p className="px-4 py-6 text-center text-sm text-zinc-500">No changes yet.</p> : (
        <ul className="divide-y divide-black/5 dark:divide-white/5">
          {rows.map((r) => (
            <li key={r.changeId} className="flex items-start gap-3 px-4 py-2.5 text-xs">
              <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_TONE[r.status] ?? 'bg-zinc-500/10 text-zinc-500')}>{r.status.toLowerCase().replace('_', ' ')}</span>
              <div className="min-w-0 flex-1">
                <p className="text-zinc-800 dark:text-zinc-200"><span className="font-medium">{r.accountName}</span>: {r.summary}</p>
                {r.error && <p className="text-rose-600 dark:text-rose-400">{r.error}</p>}
              </div>
              <span className="shrink-0 text-zinc-400">{formatDistanceToNow(new Date(r.appliedAt ?? r.createdAt), { addSuffix: true })}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
