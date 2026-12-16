'use client';

/** What to do with each Amazon product of a brand today, and whether each one is kept or being sold out. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { downloadCsv } from '@/lib/csv';
import { ACTION_LABEL, GROUP_LABEL, GROUP_OF, shortName, type ActionGroup, type ActionType, type ProductLine, type ProductState } from '@/lib/productActions';
import { Chip, btn, card, dayText, field, int, money, muted, primary, td, th, type Tone } from './ui';

interface Data { runDate: string | null; adsConnected: boolean; earlier: string | null; lines: ProductLine[]; autoTasks: boolean; canSwitch: boolean }
const TONE: Record<ActionType, Tone> = { send_fba: 'bad', stop_ads: 'bad', move_ads: 'warn', lower_bids: 'warn', start_ads: 'good', fc_stuck: 'warn', slow_stock: 'plain', listing: 'warn' };
const GROUPS = Object.keys(GROUP_LABEL) as ActionGroup[];
const days = (v: number | null) => (v == null ? '—' : v > 999 ? '999+ d' : `${Math.round(v)} d`);
const pct = (v: number | null) => (v == null ? '—' : v >= 9.99 ? 'No ad sales' : `${Math.round(v * 100)}%`);

async function save(body: unknown) {
  const r = await fetch('/api/my-brands/actions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Could not save.');
  return j.data as { tasks: { created?: number } | null };
}

export function ProductActions({ brand, name, currency }: { brand: string; name: string; currency: string }) {
  const qc = useQueryClient(), [show, setShow] = useState<'todo' | 'all' | ActionGroup>('todo'), [busy, setBusy] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['product-actions', brand],
    queryFn: async (): Promise<Data> => { const r = await fetch(`/api/my-brands/actions?brand=${encodeURIComponent(brand)}`); const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load.'); return j.data; },
  });
  if (isLoading) return <div className={muted}>Loading…</div>;
  if (error || !data) return <div className="text-sm text-red-700 dark:text-red-300">{(error as Error)?.message ?? 'Could not load.'}</div>;
  if (!data.runDate) return <div className="text-sm text-gray-600 dark:text-gray-300">No Amazon stock figures reach Desk for this brand yet.</div>;

  const change = async (body: object, ok: (r: Awaited<ReturnType<typeof save>>) => string) => {
    setBusy(true);
    try { toast.success(ok(await save({ brand, ...body }))); await qc.invalidateQueries({ queryKey: ['product-actions', brand] }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const count = (g: ActionGroup) => data.lines.filter((l) => l.actions.some((a) => GROUP_OF[a.type] === g)).length;
  const lines = data.lines.filter((l) => show === 'all' || (show === 'todo' ? l.actions.length : l.actions.some((a) => GROUP_OF[a.type] === show)));
  const csv = () => downloadCsv(`${brand}-product-actions-${data.runDate}`, ['Product', 'ASIN', 'SKUs', 'Plan', 'Sold a day', 'On sale at FBA', 'On the way or held', 'Own warehouse', 'Days on sale', 'Days with on the way', 'Ad spend 7 days', 'ACoS 7 days', 'What to do'],
    lines.map((l) => [l.name, l.asin, l.skus.join(' / '), l.state === 'KEEP' ? 'Keep selling' : 'Selling out', +l.perDay.toFixed(1), l.fba, l.onTheWay, l.fbm, l.coverNow == null ? '' : Math.round(l.coverNow), l.coverAll == null ? '' : Math.round(l.coverAll), l.spend7 ?? '', pct(l.acos7), l.actions.map((a) => a.text).join(' ')]));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {GROUPS.map((g) => <button key={g} aria-pressed={show === g} onClick={() => setShow(show === g ? 'todo' : g)} className={cn(card, 'p-3 text-left', show === g && 'ring-2 ring-[#7A71CF]')}><div className={muted}>{GROUP_LABEL[g]}</div><div className="mt-1 text-lg font-semibold text-gray-900 dark:text-white">{count(g)}</div></button>)}
      </div>
      <div className={cn(card, 'flex flex-wrap items-center gap-3')}>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-gray-900 dark:text-white">Daily tasks for the account lead: {data.autoTasks ? 'on' : 'off'}</div>
          <div className={muted}>One task for each kind of work above. Desk updates the list every morning and marks the task Done when nothing is left.</div>
        </div>
        {data.canSwitch ? <button className={data.autoTasks ? btn : primary} disabled={busy} onClick={() => change({ autoTasks: !data.autoTasks }, (r) => (data.autoTasks ? 'Daily tasks are off. Open tasks stay.' : `Daily tasks are on.${r.tasks?.created ? ` ${r.tasks.created} made for today.` : ''}`))}>{data.autoTasks ? 'Switch off' : 'Switch on'}</button> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={field} value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Which products"><option value="todo">Products with something to do</option><option value="all">All products</option>{GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select>
        <span className={muted}>Amazon figures of {dayText(data.runDate)}.{data.adsConnected ? '' : ' Ads are left out: not connected yet, or the brand also sells through Amazon Vendor.'}{data.earlier ? '' : ' Units stuck at Amazon show once there is a week of figures.'}</span>
        <button className={cn(btn, 'ml-auto')} onClick={csv}>Download</button>
      </div>
      {lines.length ? (
        <div className="max-h-[32rem] overflow-auto"><table className="w-full">
          <thead className="sticky top-0 bg-gray-50 dark:bg-[#131317]"><tr>{['Product', 'What to do', 'Sold a day', 'FBA', 'On the way / held', 'Own warehouse', 'Days on sale', 'Ad spend 7 d', 'ACoS 7 d'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {lines.map((l) => (
              <tr key={l.asin} className="align-top">
                <td className={cn(td, 'min-w-56 max-w-72')}><div title={l.name}>{shortName(l.name)}</div><div className={muted}>{l.asin}</div><select className={cn(field, 'mt-1.5 text-xs')} value={l.state} disabled={busy} aria-label={`Plan for ${l.name}`} onChange={(e) => change({ products: [{ asin: l.asin, state: e.target.value as ProductState }] }, () => 'Saved')}><option value="KEEP">Keep selling</option><option value="SELLOUT">Sell out, then stop</option></select></td>
                <td className={cn(td, 'min-w-80')}>{l.actions.length ? <div className="flex flex-col gap-1.5">{l.actions.map((a) => <div key={a.type}><Chip t={TONE[a.type]}>{ACTION_LABEL[a.type]}</Chip> <span className="text-gray-700 dark:text-gray-200">{a.text}</span></div>)}</div> : <span className={muted}>Nothing to do</span>}</td>
                <td className={td}>{l.perDay.toFixed(1)}</td><td className={td}>{int(l.fba)}</td><td className={td}>{l.onTheWay ? int(l.onTheWay) : '—'}</td><td className={td}>{l.fbm ? int(l.fbm) : '—'}</td><td className={td}>{days(l.coverNow)}</td>
                <td className={td}>{l.spend7 ? money(l.spend7, currency) : '—'}</td><td className={td}>{pct(l.acos7)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <div className="text-sm text-gray-700 dark:text-gray-200">Nothing to do for {name} here today.</div>}
    </div>
  );
}
