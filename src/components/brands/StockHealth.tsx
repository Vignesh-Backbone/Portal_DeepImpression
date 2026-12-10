'use client';

/**
 * Inventory health of one brand: 20 days of cover is healthy, counting stock in hand plus what is on the way
 * (in transit, appointment booked, open PO). The KAM or Operations enter what is on the way here.
 */
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { downloadCsv } from '@/lib/csv';
import type { KamHome } from '@/lib/kamHomeData';
import { LOW_COVER_DAYS } from '@/lib/kamHome';
import { Chip, btn, card, dayText, field, h2, int, muted, primary, td, th, type Tone } from './ui';

type Brand = KamHome['brands'][number];
type Line = Brand['stock']['lines'][number];
const KIND: Record<string, string> = { IN_TRANSIT: 'In transit', APPOINTMENT: 'Appointment booked', OPEN_PO: 'Open PO' };
export const STATE: Record<Line['state'], [Tone, string]> = { out: ['bad', 'Out of stock'], low: ['warn', `Under ${LOW_COVER_DAYS} days`], ok: ['good', 'Healthy'], slow: ['plain', 'Over 120 days / not selling'] };
const days = (v: number | null) => (v == null ? '—' : `${Math.round(v)} d`);

export const stockHead = ['Brand', 'Platform', 'SKU', 'Product', 'Stock in hand', 'On the way', 'Sold a day', 'Days (stock only)', 'Days (with on the way)', `Units needed for ${LOW_COVER_DAYS} days`, 'Status'];
export const stockRows = (b: Brand) => b.stock.lines.map((l) => [b.name, l.platform, l.sku, l.product, l.stock, l.inbound, l.perDay, l.cover, l.coverAll, l.reorder, STATE[l.state][1]]);

async function send(method: string, body: unknown) {
  const r = await fetch('/api/my-brands/inbound', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Could not save.');
}

function AddInbound({ b, onSaved }: { b: Brand; onSaved: () => void }) {
  const options = useMemo(() => b.skus.map((s) => ({ key: `${s.platform}|${s.sku}`, label: `${s.platform} · ${s.product.slice(0, 50)} (${s.sku})`, s })), [b]);
  const [pick, setPick] = useState(''), [qty, setQty] = useState(''), [kind, setKind] = useState('IN_TRANSIT'), [ref, setRef] = useState(''), [expected, setExpected] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => {
    const o = options.find((x) => x.key === pick);
    if (!o) return;
    setBusy(true);
    try { await send('POST', { brand: b.slug, platform: o.s.platform, sku: o.s.sku, product: o.s.product, qty, kind, ref, expected }); toast.success('Added. It now counts in the days of stock.'); setQty(''); setRef(''); setExpected(''); onSaved(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className={cn(field, 'max-w-sm')} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Product"><option value="">Product…</option>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
      <select className={field} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input className={cn(field, 'w-24')} inputMode="numeric" placeholder="Units" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Units" />
      <input className={cn(field, 'w-40')} placeholder="Shipment / appt / PO no." value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Reference" />
      <input className={field} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} aria-label="Expected date" />
      <button className={primary} disabled={busy || !pick || !qty} onClick={go}>Add</button>
    </div>
  );
}

export function StockHealth({ b, month, onSaved }: { b: Brand; month: string; onSaved: () => void }) {
  const [show, setShow] = useState<'attention' | 'all'>('attention');
  const lines = show === 'all' ? b.stock.lines : b.stock.lines.filter((l) => l.state === 'out' || l.state === 'low');
  const close = async (id: string, status: 'RECEIVED' | 'CANCELLED') => { try { await send('PATCH', { id, status }); toast.success(status === 'RECEIVED' ? 'Marked received' : 'Removed'); onSaved(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {([['Products tracked', b.stock.tracked, 'plain'], ['Healthy (20+ days)', b.stock.healthy, 'good'], [`Under ${LOW_COVER_DAYS} days`, b.stock.low, b.stock.low ? 'warn' : 'good'], ['Out of stock', b.stock.out, b.stock.out ? 'bad' : 'good'], ['Over 120 days / idle', b.stock.slow, 'plain']] as [string, number, Tone][]).map(([l, v, t]) => (
          <div key={l} className={cn(card, 'p-3')}><div className={muted}>{l}</div><div className="mt-1 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">{v}{t !== 'plain' && v ? <Chip t={t}>{t === 'bad' ? 'Act' : t === 'warn' ? 'Plan' : 'OK'}</Chip> : null}</div></div>
        ))}
      </div>
      <div className={muted}>Days of stock = (stock in hand + on the way) ÷ units sold a day this month. Healthy is {LOW_COVER_DAYS} days or more. &ldquo;Units needed&rdquo; is what to send to reach {LOW_COVER_DAYS} days.</div>
      {b.stock.tracked === 0 ? <div className={cn(muted, 'text-sm')}>No stock figures reach the portal for this brand yet.</div> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select className={field} value={show} onChange={(e) => setShow(e.target.value as 'attention' | 'all')} aria-label="Which products"><option value="attention">Needs attention</option><option value="all">All products</option></select>
            <button className={cn(btn, 'ml-auto')} onClick={() => downloadCsv(`${b.slug}-inventory-${month}`, stockHead, stockRows(b))}>Download inventory</button>
          </div>
          {lines.length ? (
            <div className="max-h-[26rem] overflow-auto"><table className="w-full">
              <thead className="sticky top-0 bg-gray-50 dark:bg-[#131317]"><tr>{['Product', 'Platform', 'In hand', 'On the way', 'Sold a day', 'Days (in hand)', 'Days (with on the way)', 'Units needed', 'Status'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {lines.map((l) => (
                  <tr key={`${l.platform}|${l.sku}`}>
                    <td className={cn(td, 'max-w-64')}><div className="truncate" title={l.product}>{l.product}</div><div className={muted}>{l.sku}</div></td>
                    <td className={td}>{l.platform}</td><td className={td}>{int(l.stock)}</td><td className={td}>{l.inbound ? int(l.inbound) : '—'}</td><td className={td}>{l.perDay.toFixed(1)}</td>
                    <td className={td}>{days(l.cover)}</td><td className={cn(td, 'font-medium')}>{days(l.coverAll)}</td><td className={td}>{l.reorder ? int(l.reorder) : '—'}</td>
                    <td className={td}><Chip t={STATE[l.state][0]}>{STATE[l.state][1]}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <div className="text-sm text-gray-700 dark:text-gray-200">Every product has {LOW_COVER_DAYS} days of stock or more.</div>}
        </>
      )}
      <div className={cn(card, 'flex flex-col gap-2')}>
        <div className={h2}>Stock on the way</div>
        <div className={muted}>Add a shipment in transit, a booked appointment or an open PO. It counts in the days of stock until you mark it received.</div>
        {b.inbound.length ? (
          <table className="w-full"><thead><tr>{['Product', 'Platform', 'Type', 'Units', 'Reference', 'Expected', ''].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">{b.inbound.map((r) => (
              <tr key={r.id}><td className={cn(td, 'max-w-56 truncate')} title={r.product ?? r.sku}>{r.product ?? r.sku}</td><td className={td}>{r.platform}</td><td className={td}>{KIND[r.kind] ?? r.kind}</td><td className={td}>{int(r.qty)}</td><td className={td}>{r.ref ?? '—'}</td><td className={td}>{dayText(r.expected)}</td>
                <td className={td}><div className="flex gap-1"><button className={btn} onClick={() => close(r.id, 'RECEIVED')}>Received</button><button className={cn(btn, 'border-transparent')} onClick={() => close(r.id, 'CANCELLED')}>Remove</button></div></td></tr>
            ))}</tbody></table>
        ) : <div className={cn(muted, 'text-sm')}>Nothing on the way entered for this brand.</div>}
        {b.skus.length ? <AddInbound b={b} onSaved={onSaved} /> : null}
      </div>
    </div>
  );
}
