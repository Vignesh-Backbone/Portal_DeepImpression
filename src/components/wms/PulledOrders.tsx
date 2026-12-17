'use client';

import { channelPlatform } from '@/lib/wms/pool';

import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Link2, Loader2 } from 'lucide-react';
import { itemsFor, planDay, readSkuMap } from '@/lib/wms/orderSync';
import type { Pool } from '@/lib/wms/pool';
import { cn } from '@/lib/utils';
import { postForm } from '@/components/wms/BookShipment';
import { PickupAddresses } from '@/components/wms/PickupAddresses';

const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-200 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const input = 'rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white';
const muted = 'text-gray-500 dark:text-violet-300/55';
const n = (v: number) => v.toLocaleString('en-IN');
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });

type Run = (payload: Record<string, unknown>, ok: string) => Promise<boolean>;

/**
 * Orders pulled from Shiprocket (Website) and EasyEcom (CRED), waiting for the warehouse team. Each day and channel is
 * confirmed once and becomes one Daily dispatch. An unknown SKU is matched to a warehouse product first (remembered).
 */
export function PulledOrders({ pool, connected, admin, busy, run, pickups = [], onChanged }: { pool: Pool; connected: boolean; admin: boolean; busy: boolean; run: Run; pickups?: string[]; onChanged?: () => void }) {
  const map = useMemo(() => readSkuMap(pool.skuMap.map((m) => ({ sku: m.sku, item_code: m.code, qty_per: m.per }))), [pool.skuMap]);
  const codes = useMemo(() => new Set(pool.items.map((i) => i.code)), [pool.items]);
  const groups = useMemo(() => {
    const keys = [...new Set(pool.drafts.map((d) => `${d.shippedOn}|${d.channel}`))].sort().reverse();
    return keys.map((k) => { const [date, channel] = k.split('|'); return planDay(pool.drafts, date, channel, map, codes); });
  }, [pool.drafts, map, codes]);
  const unmatched = useMemo(() => [...new Set(pool.drafts.filter((d) => !itemsFor(d.sku, map, codes)).map((d) => d.sku))], [pool.drafts, map, codes]);
  const [entity, setEntity] = useState('');
  const [matching, setMatching] = useState<string | null>(null);
  const [pick, setPick] = useState<{ code: string; per: number }[]>([{ code: '', per: 1 }]);
  const [check, setCheck] = useState<string | null>(null);

  const productOf = (sku: string) => pool.drafts.find((d) => d.sku === sku)?.product ?? '';

  return (
    <div className={cn(card, 'p-4')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-white">Orders from Shiprocket and EasyEcom</p>
          <p className={cn('text-xs', muted)}>
            {connected ? 'Website orders shipped through Shiprocket are pulled every morning at 8:30. They take no stock until you confirm the day.' : 'Shiprocket is not connected yet: an admin adds its API user in Vercel.'} CRED (EasyEcom) comes next.
          </p>
        </div>
        <div className="flex gap-2">
          {admin && connected && (
            <button className={ghost} disabled={busy} onClick={async () => {
              try {
                const r = await postForm<{ orders: number; shippedLines: number; statuses: string[] }>('/api/wms/pool', { action: 'shiprocket-check' });
                setCheck(`Connected. ${r.orders} orders in the last 10 days (first page); ${r.shippedLines} product lines have left the warehouse. Statuses: ${r.statuses.join(', ') || 'none'}.`);
              } catch (e) { setCheck((e as Error).message); }
            }}><Link2 className="h-4 w-4" />Check connection</button>
          )}
          {connected && <button className={ghost} disabled={busy} onClick={() => run({ action: 'orders-pull' }, 'Orders pulled.')}><Download className="h-4 w-4" />Pull now</button>}
        </div>
      </div>
      {check && <p className="mt-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-700 dark:bg-white/5 dark:text-violet-200">{check}</p>}
      {connected && <PickupAddresses ours={pickups} admin={admin} onSaved={() => onChanged?.()} />}

      {unmatched.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">{unmatched.length} SKU{unmatched.length > 1 ? 's are' : ' is'} not matched to a warehouse product yet</p>
          <div className="mt-2 flex flex-wrap gap-2">{unmatched.map((s) => <button key={s} className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs hover:bg-amber-100" onClick={() => { setMatching(s); setPick([{ code: '', per: 1 }]); }}>{s}{productOf(s) && ` · ${productOf(s).slice(0, 40)}`}</button>)}</div>
          {matching && (
            <div className="mt-3 space-y-2 rounded-lg bg-white p-3 text-gray-900 dark:text-gray-100">
              <p className="text-xs">One <b>{matching}</b> is (a combo: add each product):</p>
              {pick.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <select aria-label="Warehouse product" className={cn(input, 'flex-1')} value={p.code} onChange={(e) => setPick((x) => x.map((y, j) => (j === i ? { ...y, code: e.target.value } : y)))}>
                    <option value="">Choose a product…</option>
                    {pool.items.map((it) => <option key={it.code} value={it.code}>{it.name} · {it.code}</option>)}
                  </select>
                  <input aria-label="Units in one" type="number" min={1} max={100} className={cn(input, 'w-20')} value={p.per} onChange={(e) => setPick((x) => x.map((y, j) => (j === i ? { ...y, per: Math.max(1, Number(e.target.value) || 1) } : y)))} />
                </div>
              ))}
              <div className="flex justify-between">
                <button className="text-xs text-brand hover:underline" onClick={() => setPick((x) => [...x, { code: '', per: 1 }])}>+ another product (combo)</button>
                <div className="flex gap-2">
                  <button className="text-xs text-gray-500" onClick={() => setMatching(null)}>Cancel</button>
                  <button className={primary} disabled={busy || !pick.some((p) => p.code)} onClick={async () => { if (await run({ action: 'sku-map', sku: matching, items: pick.filter((p) => p.code) }, 'Matched. Future orders of this SKU use it too.')) setMatching(null); }}>Save match</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {groups.length === 0 ? <p className={cn('mt-3 text-sm', muted)}>No pulled orders waiting.</p> : (
        <div className="mt-3 space-y-2">
          {pool.entities.length > 0 && (
            <label className={cn('flex items-center gap-2 text-xs', muted)}>Billing company for confirmed days
              <select className={input} value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">Not set</option>{pool.entities.map((e) => <option key={e}>{e}</option>)}</select>
            </label>
          )}
          {groups.map((g) => {
            const units = g.lines.reduce((t, l) => t + l.qty, 0);
            return (
              <div key={`${g.date}${g.channel}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 p-3 dark:border-violet-900/30">
                <div className="text-sm">
                  <p className="font-medium text-gray-900 dark:text-white">{day(g.date)} · {g.channel}: {n(g.orders)} orders, {n(units)} units</p>
                  <p className={cn('text-xs', muted)}>{g.lines.map((l) => `${pool.items.find((i) => i.code === l.code)?.name ?? l.code} × ${n(l.qty)}`).join(' · ')}{g.unmatched.length > 0 && ` · not matched: ${g.unmatched.join(', ')}`}</p>
                </div>
                <div className="flex gap-2">
                  <button className="text-xs text-gray-500 hover:text-gray-800" disabled={busy} onClick={() => { if (window.confirm(`Leave out the ${g.orders} orders of ${day(g.date)} (${g.channel})? They take no stock and are not pulled again.`)) run({ action: 'skip-drafts', ids: g.draftIds }, 'Left out.'); }}>Leave out</button>
                  <button className={primary} disabled={busy || g.unmatched.length > 0} title={g.unmatched.length ? 'Match the SKUs first' : undefined}
                    onClick={() => { if (window.confirm(`Confirm ${day(g.date)} ${g.channel}: ${n(units)} units leave the warehouse and come off ${channelPlatform(pool.platforms, g.channel)}?`)) run({ action: 'confirm-day', date: g.date, channel: g.channel, entity }, 'Day confirmed: stock updated.'); }}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Confirm day
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
