'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { AlertTriangle, Copy, Link2, Loader2, PlugZap, RefreshCw, Unplug } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useClients } from '@/hooks/useClients';
import { useDisconnectSeller, useLinkSeller, usePullSeller, useSellerInvite, useSellerSetup, useTestSeller } from '@/hooks/useAmazonSeller';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';

const SELECT = 'h-9 min-w-[10rem] rounded-lg border border-black/10 bg-white px-2 text-sm text-zinc-800 focus:outline-none focus:ring-2 focus:ring-brand dark:border-white/10 dark:bg-surface-dark-3 dark:text-zinc-100';
const BTN = 'flex h-8 items-center gap-1.5 rounded-lg border border-black/10 px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-black/[0.04] disabled:opacity-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]';
const CODE = 'rounded bg-zinc-100 px-1 text-xs dark:bg-white/10';

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-zinc-500">{label}</p>
      <div className="flex items-center gap-2 rounded-lg border border-black/10 bg-zinc-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
        <code className="min-w-0 flex-1 truncate text-xs">{value}</code>
        <button type="button" onClick={() => { void navigator.clipboard.writeText(value).then(() => toast.success(`${label} copied`)); }} className="flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-xs font-medium dark:border-white/10"><Copy className="size-3" /> Copy</button>
      </div>
    </div>
  );
}

export default function AmazonSellerPage() {
  const router = useRouter();
  const { isAdmin, isLoading: authLoading } = useAuth();
  useEffect(() => { if (!authLoading && !isAdmin) router.replace('/dashboard'); }, [authLoading, isAdmin, router]);

  const setup = useSellerSetup();
  const clients = useClients();
  const invite = useSellerInvite();
  const test = useTestSeller();
  const pull = usePullSeller();
  const link = useLinkSeller();
  const disconnect = useDisconnectSeller();

  const [clientId, setClientId] = useState('');
  const [country, setCountry] = useState('IN');
  const [kind, setKind] = useState<'seller' | 'vendor'>('seller');
  const [made, setMade] = useState<{ url: string; clientName: string; store: string; validDays: number } | null>(null);

  if (authLoading || !isAdmin) return null;
  const s = setup.data;
  const sorted = [...(clients.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      <PageHeader title="Amazon · Seller and vendor accounts" description="Each client authorises Backbone once from its own Seller Central or Vendor Central. Desk then reads that account's data by itself."
        actions={<Link href="/amazon-ads/accounts" className={cn(BTN, 'h-9 px-3 text-sm')}>Amazon Ads accounts</Link>} />

      {s && (!s.app.configured || s.connections.length === 0) && (
        <Card><CardBody className="space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
          <p className="font-medium text-zinc-900 dark:text-white">Setting up the Amazon app</p>
          <p>In Seller Central → Apps and Services → Develop Apps, open Backbone&apos;s app (Edit App) and paste these two addresses exactly:</p>
          <CopyRow label="OAuth Login URI" value={s.app.loginUri} />
          <CopyRow label="OAuth Redirect URI" value={s.app.redirectUri} />
          {!s.app.configured && (
            <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>Still missing in Vercel (Production environment variables, never in chat): {s.app.missing.map((k) => <code key={k} className={cn(CODE, 'mr-1')}>{k}</code>)}. Add them, then redeploy.</span>
            </p>
          )}
          {s.app.configured && s.app.draft && <p className="text-xs text-zinc-500">The app is marked as Draft (<code className={CODE}>AMAZON_SP_DRAFT</code>), so links ask Amazon for the test version. Remove that setting once Amazon publishes the app.</p>}
        </CardBody></Card>
      )}

      {s?.app.configured && (
        <Card><CardBody className="space-y-3">
          <p className="text-sm font-medium text-zinc-900 dark:text-white">Connect a client</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Make a link and send it to the brand. Whoever opens it must be signed in to that brand&apos;s Seller Central or Vendor Central as the main account holder; they click Confirm on Amazon and are done.</p>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Client" value={clientId} onChange={(e) => { setClientId(e.target.value); setMade(null); }} className={SELECT}>
              <option value="">Choose a client…</option>
              {sorted.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Seller or vendor" value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setMade(null); }} className={SELECT}>
              <option value="seller">Seller Central</option>
              <option value="vendor">Vendor Central</option>
            </select>
            <select aria-label="Amazon store" value={country} onChange={(e) => { setCountry(e.target.value); setMade(null); }} className={SELECT}>
              {s.stores.map((m) => <option key={m.country} value={m.country}>{m.label}</option>)}
            </select>
            <button type="button" disabled={!clientId || invite.isPending} onClick={() => invite.mutate({ clientId, country, kind }, { onSuccess: setMade })}
              className="flex h-9 items-center gap-2 rounded-lg bg-[#FF9900] px-3.5 text-sm font-medium text-zinc-900 transition-opacity hover:opacity-90 disabled:opacity-50">
              {invite.isPending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />} Make link
            </button>
          </div>
          {made && <CopyRow label={`Link for ${made.clientName} · ${made.store} · works for ${made.validDays} days`} value={made.url} />}
        </CardBody></Card>
      )}

      <Card>
        <div className="border-b border-black/10 p-4 text-sm font-medium text-zinc-900 dark:border-white/10 dark:text-white">Connected accounts{s ? ` (${s.connections.length})` : ''}</div>
        {setup.isLoading ? <CardBody><Loader2 className="size-4 animate-spin text-zinc-400" /></CardBody>
          : !s?.connections.length ? <CardBody className="text-sm text-zinc-500">None yet. A seller account appears here as soon as a brand uses its link.</CardBody>
          : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="text-xs text-zinc-500">
                  <tr className="border-b border-black/10 dark:border-white/10">
                    <th className="px-4 py-2.5 text-left font-medium">Seller</th>
                    <th className="px-3 py-2.5 text-left font-medium">Client</th>
                    <th className="px-3 py-2.5 text-left font-medium">Authorised</th>
                    <th className="px-3 py-2.5 text-left font-medium">Status</th>
                    <th className="px-3 py-2.5 text-left font-medium">Data</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {s.connections.map((c) => (
                    <tr key={c.id} className="border-b border-black/5 last:border-0 dark:border-white/5">
                      <td className="px-4 py-3"><span className="font-medium text-zinc-900 dark:text-white">{c.sellingPartnerId}</span> <span className="text-xs text-zinc-500">· {c.kind === 'vendor' ? 'Vendor' : 'Seller'} · {c.country}</span></td>
                      <td className="px-3 py-3">
                        <select aria-label="Client for this seller" value={c.clientId ?? ''} onChange={(e) => link.mutate({ id: c.id, clientId: e.target.value || null })} className={cn(SELECT, 'h-8 text-xs', !c.clientId && 'border-amber-400')}>
                          <option value="">Not linked</option>
                          {sorted.map((cl) => <option key={cl.id} value={cl.id}>{cl.name}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-3 text-xs text-zinc-500">
                        {format(new Date(c.consentAt), 'd MMM yyyy')}
                        <span className={cn('block', c.state !== 'ok' && 'font-medium text-amber-600 dark:text-amber-400')}>{c.state === 'expired' ? 'Over a year old: send a new link' : `${c.daysLeft} days left`}</span>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {c.lastError ? <span className="flex items-start gap-1 text-rose-600 dark:text-rose-400"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {c.lastError}</span>
                          : c.lastCheckedAt ? <span className="text-emerald-600 dark:text-emerald-400">Working · tested {format(new Date(c.lastCheckedAt), 'd MMM, HH:mm')}</span>
                          : <span className="text-zinc-500">Not tested yet</span>}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {c.data.error ? <span className="flex items-start gap-1 text-rose-600 dark:text-rose-400"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {c.data.error}</span>
                          : c.data.syncedAt ? <span className="text-emerald-600 dark:text-emerald-400">Last rows {format(new Date(c.data.syncedAt), 'd MMM, HH:mm')}</span>
                          : <span className="text-zinc-500">{c.data.started ? 'Waiting for Amazon' : 'Starts at the next half hour'}</span>}
                        {c.data.waiting > 0 && <span className="block text-zinc-500">{c.data.waiting} report{c.data.waiting === 1 ? '' : 's'} still to come</span>}
                        {c.data.failed > 0 && !c.data.error && <span className="block text-amber-600 dark:text-amber-400" title={c.data.lastFailure ?? undefined}>{c.data.failed} could not be read</span>}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-2">
                          {c.clientId && <a className={BTN} href={`/client/amazon?as=${encodeURIComponent(c.clientId)}&account=${encodeURIComponent(c.id)}`} target="_blank" rel="noopener">View data</a>}
                          <button type="button" className={BTN} disabled={pull.isPending} onClick={() => pull.mutate(c.id)}>{pull.isPending && pull.variables === c.id ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Pull now</button>
                          <button type="button" className={BTN} disabled={test.isPending} onClick={() => test.mutate(c.id)}>{test.isPending && test.variables === c.id ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Test</button>
                          <button type="button" className={BTN} disabled={disconnect.isPending} onClick={() => { if (window.confirm(`Disconnect seller ${c.sellingPartnerId}? Desk stops reading it. The brand would need a new link to connect again.`)) disconnect.mutate(c.id); }}><Unplug className="size-3.5" /> Disconnect</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>
    </div>
  );
}
