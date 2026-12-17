'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { OUTCOMES, availableAt, type ItemStock, type Outcome, type Pool } from '@/lib/wms/pool';
import { GENERAL, NOT_SET, badLocation, parseBadKey, type Bin } from '@/lib/wms/locations';
import { cn } from '@/lib/utils';

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-200 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2.5 text-sm text-gray-700 dark:text-violet-200';
const strong = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-violet-300/55';
const n = (v: number) => v.toLocaleString('en-IN');
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
type Run = (payload: Record<string, unknown>, ok: string) => Promise<boolean>;

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn(card, 'my-8 w-full max-w-lg p-5')}>
        <div className="mb-4 flex items-center justify-between"><h2 className={cn('text-base font-semibold', strong)}>{title}</h2><button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        {children}
      </div>
    </div>
  );
}
const Buttons = ({ onClose, ok, disabled, onGo }: { onClose: () => void; ok: string; disabled: boolean; onGo: () => void }) => (
  <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Close</button><button className={primary} disabled={disabled} onClick={onGo}>{ok}</button></div>
);
const whole = (v: string) => Math.floor(Number(v)) || 0;

/** Sellable stock from one location to another: Not allocated ⇄ a platform, or platform → platform. */
export function MoveStock({ pool, item, busy, run, onClose }: { pool: Pool; item: ItemStock; busy: boolean; run: Run; onClose: () => void }) {
  const places = [GENERAL, ...pool.platforms];
  const [from, setFrom] = useState(item.unallocated > 0 ? GENERAL : places.find((p) => availableAt(item, p) > 0) ?? GENERAL);
  const [to, setTo] = useState(pool.platforms[0] ?? GENERAL), [qty, setQty] = useState(''), [note, setNote] = useState('');
  const max = availableAt(item, from), v = whole(qty), dest = to !== from ? to : places.find((p) => p !== from) ?? GENERAL;
  return (
    <Dialog title={`Move stock · ${item.name}`} onClose={onClose}>
      <p className={cn('mb-3 text-sm', muted)}>{places.map((p) => `${p} ${n(p === GENERAL ? Math.max(item.unallocated, 0) : item.platforms[p]?.allocated ?? 0)}`).join(' · ')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={label}>From</span><select className={input} value={from} onChange={(e) => setFrom(e.target.value)}>{places.map((p) => <option key={p} value={p}>{p} ({n(availableAt(item, p))} free)</option>)}</select></label>
        <label className="block"><span className={label}>To</span><select className={input} value={dest} onChange={(e) => setTo(e.target.value)}>{places.filter((p) => p !== from).map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="block"><span className={label}>Units (up to {n(max)})</span><input type="number" min={1} max={max} className={input} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="block"><span className={label}>Note</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>Units blocked in a booked shipment plan cannot be moved.</p>
      <Buttons onClose={onClose} ok="Move" disabled={busy || v < 1 || v > max} onGo={async () => { if (await run({ action: 'move', code: item.code, from, to: dest, qty: v, note }, `${n(v)} moved from ${from} to ${dest}.`)) onClose(); }} />
    </Dialog>
  );
}

/** Sellable units found damaged: into "Damaged · <platform>". */
export function MarkDamaged({ pool, item, busy, run, onClose }: { pool: Pool; item: ItemStock; busy: boolean; run: Run; onClose: () => void }) {
  const places = [GENERAL, ...pool.platforms];
  const [from, setFrom] = useState(places.find((p) => availableAt(item, p) > 0) ?? GENERAL), [platform, setPlatform] = useState(''), [qty, setQty] = useState(''), [note, setNote] = useState('');
  const max = availableAt(item, from), v = whole(qty), tag = from === GENERAL ? platform : from;
  return (
    <Dialog title={`Mark damaged · ${item.name}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={label}>Taken from</span><select className={input} value={from} onChange={(e) => setFrom(e.target.value)}>{places.map((p) => <option key={p} value={p}>{p} ({n(availableAt(item, p))} free)</option>)}</select></label>
        {from === GENERAL && <label className="block"><span className={label}>Damage belongs to</span><select className={input} value={platform} onChange={(e) => setPlatform(e.target.value)}><option value="">{NOT_SET}</option>{pool.platforms.map((p) => <option key={p}>{p}</option>)}</select></label>}
        <label className="block"><span className={label}>Units (up to {n(max)})</span><input type="number" min={1} max={max} className={input} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="block sm:col-span-2"><span className={label}>What is wrong</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Box crushed, not powering on…" /></label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>They leave sellable stock and go to <b className={strong}>{badLocation('DAMAGED', tag)}</b>. After inspection they can go back to sellable.</p>
      <Buttons onClose={onClose} ok="Mark damaged" disabled={busy || v < 1 || v > max} onGo={async () => { if (await run({ action: 'damage', code: item.code, from, platform: tag, qty: v, note }, `${n(v)} moved to ${badLocation('DAMAGED', tag)}.`)) onClose(); }} />
    </Dialog>
  );
}

/** Units returned by a platform: into "Returns · <platform>" until they are inspected. */
export function RecordReturn({ pool, busy, run, onClose }: { pool: Pool; busy: boolean; run: Run; onClose: () => void }) {
  const [v, setV] = useState({ code: '', platform: pool.platforms[0] ?? '', qty: '', ref: '', date: today(), note: '' });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Dialog title="Record a return" onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2"><span className={label}>Product</span><select className={input} value={v.code} onChange={set('code')}><option value="">Choose a product…</option>{pool.items.map((i) => <option key={i.code} value={i.code}>{i.name} · {i.code}</option>)}</select></label>
        <label className="block"><span className={label}>Returned by</span><select className={input} value={v.platform} onChange={set('platform')}>{pool.platforms.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="block"><span className={label}>Units</span><input type="number" min={1} className={input} value={v.qty} onChange={set('qty')} /></label>
        <label className="block"><span className={label}>Arrived on</span><input type="date" max={today()} className={input} value={v.date} onChange={set('date')} /></label>
        <label className="block"><span className={label}>Return / RTO / removal ref</span><input className={input} value={v.ref} onChange={set('ref')} /></label>
        <label className="block sm:col-span-2"><span className={label}>Note</span><input className={input} value={v.note} onChange={set('note')} /></label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>Returns are not sellable until inspected. They wait in <b className={strong}>{badLocation('RETURNS', v.platform)}</b>.</p>
      <Buttons onClose={onClose} ok="Record return" disabled={busy || !v.code || whole(v.qty) < 1} onGo={async () => { if (await run({ action: 'return', ...v, qty: whole(v.qty) }, `Return recorded in ${badLocation('RETURNS', v.platform)}.`)) onClose(); }} />
    </Dialog>
  );
}

/** The result of inspecting units in a damaged or returns location. */
export function Inspect({ pool, item, bucket, busy, run, onClose }: { pool: Pool; item: ItemStock; bucket: string; busy: boolean; run: Run; onClose: () => void }) {
  const { bin, platform } = parseBadKey(bucket);
  const have = item.bad[bucket] ?? 0;
  const outcomes = (Object.keys(OUTCOMES) as Outcome[]).filter((o) => !(o === 'DAMAGED' && bin === 'DAMAGED'));
  const [outcome, setOutcome] = useState<Outcome>('SELLABLE'), [to, setTo] = useState(platform && pool.platforms.includes(platform) ? platform : GENERAL), [qty, setQty] = useState(String(have)), [note, setNote] = useState('');
  const v = whole(qty);
  const where = outcome === 'SELLABLE' ? to : outcome === 'DAMAGED' ? badLocation('DAMAGED', platform) : OUTCOMES[outcome];
  return (
    <Dialog title={`Inspect · ${item.name}`} onClose={onClose}>
      <p className={cn('mb-3 text-sm', muted)}>{n(have)} in <b className={strong}>{badLocation(bin, platform)}</b>.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={label}>Result</span><select className={input} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>{outcomes.map((o) => <option key={o} value={o}>{OUTCOMES[o]}</option>)}</select></label>
        {outcome === 'SELLABLE' && <label className="block"><span className={label}>Goes to</span><select className={input} value={to} onChange={(e) => setTo(e.target.value)}>{[GENERAL, ...pool.platforms].map((p) => <option key={p}>{p}</option>)}</select></label>}
        <label className="block"><span className={label}>Units (up to {n(have)})</span><input type="number" min={1} max={have} className={input} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="block sm:col-span-2"><span className={label}>Inspection note</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <Buttons onClose={onClose} ok="Save inspection" disabled={busy || v < 1 || v > have} onGo={async () => { if (await run({ action: 'inspect', code: item.code, bin, platform, qty: v, outcome, to, note }, `${n(v)} moved to ${where}.`)) onClose(); }} />
    </Dialog>
  );
}

/** Damaged and returned units by location, each with its products, and an Inspect button (staff). */
export function UnsellableTable({ pool, onInspect }: { pool: Pool; onInspect?: (item: ItemStock, bucket: string) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, { bin: Bin; platform: string; rows: { item: ItemStock; key: string; qty: number }[]; total: number }>();
    for (const i of pool.items) for (const [key, qty] of Object.entries(i.bad)) {
      if (qty <= 0) continue;
      const { bin, platform } = parseBadKey(key);
      const g = m.get(key) ?? { bin, platform, rows: [], total: 0 };
      g.rows.push({ item: i, key, qty }); g.total += qty; m.set(key, g);
    }
    return [...m.values()].sort((a, b) => (a.bin !== b.bin ? (a.bin === 'RETURNS' ? -1 : 1) : (a.platform || 'zz').localeCompare(b.platform || 'zz')));
  }, [pool.items]);
  if (!groups.length) return <p className={cn(card, 'p-6 text-center text-sm', muted)}>Nothing damaged or waiting for inspection.</p>;
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={`${g.bin}|${g.platform}`} className={cn(card, 'overflow-x-auto')}>
          <p className={cn('flex items-center justify-between px-3 pt-3 text-sm font-semibold', strong)}>{badLocation(g.bin, g.platform)}<span className={cn('text-xs font-normal', muted)}>{n(g.total)} units</span></p>
          <table className="w-full min-w-[560px]">
            <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Product</th><th className={cn(th, 'text-right')}>Units</th>{onInspect && <th className={th} />}</tr></thead>
            <tbody>{g.rows.sort((a, b) => b.qty - a.qty).map((r) => (
              <tr key={r.item.code} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20">
                <td className={td}><span className={cn('font-medium', strong)}>{r.item.name}</span><span className={cn('block text-xs', muted)}>{r.item.code}</span></td>
                <td className={cn(td, 'text-right font-medium', strong)}>{n(r.qty)}</td>
                {onInspect && <td className={cn(td, 'text-right')}><button className={ghost} onClick={() => onInspect(r.item, r.key)}>Inspect</button></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
