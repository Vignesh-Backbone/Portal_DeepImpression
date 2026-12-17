'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, ExternalLink, FileText, Loader2, PackageCheck, Plus, Search, Truck, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { CHANNELS, OLD_D2C, STATUS_LABEL, channelPlatform, type Inward, type ItemStock, type Pool, type Shipment } from '@/lib/wms/pool';
import { ProductForm } from '@/components/wms/ProductForm';
import { MovementsReport } from '@/components/wms/MovementsReport';
import { Inspect, MarkDamaged, MoveStock, RecordReturn, UnsellableTable } from '@/components/wms/StockActions';
import { SendStock } from '@/components/wms/SendStock';
import { DailyTable } from '@/components/wms/DailyTable';
import { PulledOrders } from '@/components/wms/PulledOrders';
import { DispatchDashboard, Section } from '@/components/wms/DispatchDashboard';
import { BookShipment, Docs, postForm } from '@/components/wms/BookShipment';
import { cn } from '@/lib/utils';

interface Poc { id: string; name: string; email: string; isActive: boolean; platforms: string[] }
interface State { setup: boolean; admin: boolean; manage?: boolean; sheetUrl?: string | null; clientId?: string | null; pool?: Pool; pocs?: Poc[]; shiprocket?: boolean; pickups?: string[] }

const API = '/api/wms/pool';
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
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d);
const TONE: Record<string, string> = { PLANNED: 'bg-amber-100 text-amber-900', DISPATCHED: 'bg-sky-100 text-sky-900 dark:text-sky-300', DELIVERED: 'bg-emerald-100 text-emerald-900', CANCELLED: 'bg-gray-100 text-gray-600 dark:text-gray-400', EXPECTED: 'bg-amber-100 text-amber-900', RECEIVED: 'bg-emerald-100 text-emerald-900' };
const Pill = ({ s }: { s: string }) => <span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', TONE[s] ?? 'bg-gray-100 text-gray-700 dark:text-gray-300')}>{STATUS_LABEL[s] ?? s}</span>;

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn(card, 'my-8 w-full p-5', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="mb-4 flex items-center justify-between"><h2 className={cn('text-base font-semibold', strong)}>{title}</h2><button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        {children}
      </div>
    </div>
  );
}

export default function WarehousePoolPage() {
  const [state, setState] = useState<State | null>(null), [error, setError] = useState('');
  const [tab, setTab] = useState<'stock' | 'products' | 'unsellable' | 'shipments' | 'inwards' | 'daily' | 'movements' | 'logins'>('stock');
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: 'book' } | { kind: 'move' | 'damage'; item: ItemStock } | { kind: 'inspect'; item: ItemStock; bucket: string } | { kind: 'return' } | { kind: 'product'; item?: ItemStock } | { kind: 'dispatch' | 'deliver'; s: Shipment } | { kind: 'receive'; inward: Inward | null } | { kind: 'expect' } | { kind: 'daily' }>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { cache: 'no-store' }); const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load the warehouse.');
      setState(json.data); setError('');
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (payload: Record<string, unknown>, ok: string, files?: Record<string, File | null>) => {
    setBusy(true);
    try { await postForm(API, payload, files); toast.success(ok); setDialog(null); await load(); return true; }
    catch (e) { toast.error((e as Error).message); return false; }
    finally { setBusy(false); }
  };

  const pool = state?.pool;
  const items = useMemo(() => { const s = q.trim().toLowerCase(); return (pool?.items ?? []).filter((i) => !s || `${i.code} ${i.name} ${i.brand} ${i.fsn}`.toLowerCase().includes(s)); }, [pool, q]);
  const totals = useMemo(() => (pool?.items ?? []).reduce((t, i) => ({ onHand: t.onHand + i.onHand, allocated: t.allocated + i.allocated, blocked: t.blocked + i.blocked, unallocated: t.unallocated + Math.max(i.unallocated, 0), short: t.short + (i.unallocated < 0 ? 1 : 0) }), { onHand: 0, allocated: 0, blocked: 0, unallocated: 0, short: 0 }), [pool]);

  if (error) return <div className="p-6"><p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p></div>;
  if (!state) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the warehouse…</div>;

  const head = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Link href="/wms" className={cn('mb-1 inline-flex items-center gap-1 text-xs', muted)}><ArrowLeft className="h-3.5 w-3.5" />Warehouse</Link>
        <h1 className={cn('text-xl font-semibold', strong)}>Jins · Nibit · Brandex</h1>
        <p className={cn('text-sm', muted)}>One shared stock, split by platform. Booked shipment plans block their stock until they leave.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {state.sheetUrl && <a href={state.sheetUrl} target="_blank" rel="noopener" className={ghost}><ExternalLink className="h-4 w-4" />Open the Google Sheet</a>}
        {state.setup && <><button className={ghost} onClick={() => setDialog({ kind: 'daily' })}><ClipboardList className="h-4 w-4" />Daily dispatch</button><button className={ghost} onClick={() => setDialog({ kind: 'receive', inward: null })}><PackageCheck className="h-4 w-4" />Receive stock</button><button className={ghost} onClick={() => setDialog({ kind: 'return' })}><Undo2 className="h-4 w-4" />Record a return</button><button className={primary} onClick={() => setDialog({ kind: 'book' })}><Plus className="h-4 w-4" />Book shipment</button></>}
      </div>
    </div>
  );

  if (!state.setup) return (
    <div className="mx-auto max-w-2xl p-6">{head}
      <div className={cn(card, 'p-6')}>
        <h2 className={cn('text-base font-semibold', strong)}>Set up the warehouse database</h2>
        {state.admin ? <Setup busy={busy} onGo={(file) => run({ action: 'setup' }, 'The warehouse database is ready.', { workbook: file })} /> : <p className={cn('mt-2 text-sm', muted)}>An admin needs to set up the database first.</p>}
      </div>
    </div>
  );

  const unsellable = (pool?.items ?? []).reduce((t, i) => t + Object.values(i.bad).reduce((a, q) => a + Math.max(q, 0), 0), 0);
  const toCheck = (pool?.items ?? []).filter((i) => i.review).length;
  return (
    <div className="p-4 sm:p-6">{head}
      {state.admin && pool!.platforms.includes(OLD_D2C) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>D2C and CRED share one location. Split it: all of today’s “D2C &amp; CRED” stock becomes <b>D2C</b>, <b>CRED</b> starts at 0, and client logins on D2C &amp; CRED see both.</span>
          <button className={primary} disabled={busy} onClick={() => { if (window.confirm('Split D2C & CRED now? All its stock moves to D2C; CRED starts empty. Website orders then come off D2C and CRED orders off CRED.')) run({ action: 'split-d2c' }, 'D2C and CRED are now separate locations.'); }}>Split D2C and CRED</button>
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['In the warehouse', n(totals.onHand), 'sellable units'], ['Allocated to platforms', n(totals.allocated), `${n(totals.blocked)} blocked in plans`], ['Not allocated', n(totals.unallocated), 'free to give to a platform'], ['Damaged & returns', n(unsellable), totals.short ? `${n(totals.short)} products allocated beyond stock` : 'waiting for inspection or disposal']].map(([a, b, c], i) => (
          <div key={a} className={cn(card, 'p-4')}><p className={cn('text-xs uppercase tracking-wide', muted)}>{a}</p><p className={cn('mt-1 text-2xl font-semibold', i === 3 && unsellable > 0 ? 'text-amber-700 dark:text-amber-300' : strong)}>{b}</p><p className={cn('text-xs', muted)}>{c}</p></div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="tablist">
          {([['stock', 'Stock by location'], ['products', `Products${toCheck ? ` (${toCheck} to check)` : ''}`], ['unsellable', `Damaged & returns${unsellable ? ` (${n(unsellable)})` : ''}`], ['shipments', `Shipments (${pool!.shipments.filter((s) => s.status === 'PLANNED' || s.status === 'DISPATCHED').length} open)`], ['inwards', `Inwards (${pool!.inwards.filter((w) => w.status === 'EXPECTED').length} on the way)`], ['daily', 'Daily dispatch'], ['movements', 'Movements'], ...(state.manage ? [['logins', 'Client logins']] : [])] as [typeof tab, string][]).map(([k, name]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', tab === k ? 'bg-brand text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-violet-200 dark:hover:bg-white/5')}>{name}</button>)}
        </div>
        {(tab === 'stock' || tab === 'products') && <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" /><input aria-label="Search products" placeholder="Search product or ASIN" className={cn(input, 'w-64 pl-9')} value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      </div>

      {tab === 'stock' && (
        <div className={cn(card, 'overflow-x-auto')}>
          <table className="w-full min-w-[900px]">
            <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Product</th><th className={cn(th, 'text-right')}>In warehouse</th>{pool!.platforms.map((p) => <th key={p} className={cn(th, 'text-right')}>{p}</th>)}<th className={cn(th, 'text-right')}>Not allocated</th><th className={cn(th, 'text-right')}>Damaged / returns</th><th className={th} /></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.code} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20">
                  <td className={td}><p className={cn('font-medium', strong)}>{i.name}</p><p className={cn('text-xs', muted)}>{i.code}{i.brand && ` · ${i.brand}`}{i.unsellable > 0 && ` · ${n(i.unsellable)} unsellable`}{i.expected > 0 && ` · ${n(i.expected)} on the way in`}</p></td>
                  <td className={cn(td, 'text-right font-medium', i.onHand < 0 && 'text-red-600')}>{n(i.onHand)}</td>
                  {pool!.platforms.map((p) => { const x = i.platforms[p]; return <td key={p} className={cn(td, 'text-right')}>{x && (x.allocated || x.blocked) ? <><span className={cn('font-medium', strong)}>{n(x.allocated)}</span>{x.blocked > 0 && <span className="block text-xs text-amber-700 dark:text-amber-300">{n(x.blocked)} blocked · {n(x.free)} free</span>}</> : <span className={muted}>–</span>}</td>; })}
                  <td className={cn(td, 'text-right font-medium', i.unallocated < 0 ? 'text-red-600' : strong)}>{n(i.unallocated)}</td>
                  <td className={cn(td, 'text-right')}>{i.unsellable ? <button className="font-medium text-amber-700 hover:underline dark:text-amber-300" onClick={() => setTab('unsellable')}>{n(i.unsellable)}</button> : <span className={muted}>–</span>}</td>
                  <td className={cn(td, 'whitespace-nowrap text-right')}><button className={ghost} onClick={() => setDialog({ kind: 'move', item: i })}>Move</button> <button className={ghost} onClick={() => setDialog({ kind: 'damage', item: i })}>Damaged</button></td>
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan={pool!.platforms.length + 5} className={cn(td, 'py-8 text-center', muted)}>No product matches.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className={cn('max-w-3xl text-sm', muted)}>The master product list. Clients can add a product when they send stock; it can be used at once and shows “added by client” until someone here opens it and saves.</p><button className={primary} onClick={() => setDialog({ kind: 'product' })}><Plus className="h-4 w-4" />New product</button></div>
          <div className={cn(card, 'overflow-x-auto')}>
            <table className="w-full min-w-[900px]">
              <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Product</th><th className={th}>ASIN / code</th><th className={th}>FSN</th><th className={th}>Seller SKU</th><th className={th}>EAN · HSN</th><th className={cn(th, 'text-right')}>MRP</th><th className={th} /></tr></thead>
              <tbody>
                {[...items].sort((a, b) => (a.review ? 0 : 1) - (b.review ? 0 : 1)).map((i) => (
                  <tr key={i.code} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20">
                    <td className={td}><p className={cn('font-medium', strong)}>{i.name}{i.review && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">added by client</span>}</p><p className={cn('text-xs', muted)}>{[i.brand, i.category, i.unitsPerBox && `${i.unitsPerBox} per box`, i.addedBy && `added by ${i.addedBy}`].filter(Boolean).join(' · ')}</p></td>
                    <td className={cn(td, 'text-xs')}>{i.code}</td><td className={cn(td, 'text-xs')}>{i.fsn || '–'}</td><td className={cn(td, 'text-xs')}>{i.sku || '–'}</td><td className={cn(td, 'text-xs')}>{[i.ean, i.hsn].filter(Boolean).join(' · ') || '–'}</td>
                    <td className={cn(td, 'text-right')}>{i.mrp != null ? `₹${n(i.mrp)}` : '–'}</td>
                    <td className={cn(td, 'text-right')}><button className={ghost} onClick={() => setDialog({ kind: 'product', item: i })}>{i.review ? 'Check' : 'Edit'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'unsellable' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className={cn('max-w-3xl text-sm', muted)}>Units that cannot be sold, kept per platform: damaged in the warehouse or on arrival, and returns waiting for inspection. “Inspect” sends good units back to sellable stock, or moves them to Damaged, disposal or back to the client.</p><button className={ghost} onClick={() => setDialog({ kind: 'return' })}><Undo2 className="h-4 w-4" />Record a return</button></div>
          <UnsellableTable pool={pool!} onInspect={(item, bucket) => setDialog({ kind: 'inspect', item, bucket })} />
        </div>
      )}

      {tab === 'movements' && <div className="space-y-3"><p className={cn('max-w-3xl text-sm', muted)}>Every movement of stock. An entry made by mistake (a GRN, a move, damage, a return, an inspection, a dispatch without its delivery GRN) can be undone: opposite entries are added and both stay in the register. Daily dispatches use “Take back”.</p><MovementsReport moves={pool!.movements} onUndo={(ref, what) => { const reason = window.prompt(`Undo ${ref} (${what}, and every line of this entry)? Write why:`); if (reason?.trim()) run({ action: 'undo', ref, reason }, `${ref} undone.`); }} /></div>}

      {tab === 'shipments' && (
        <div className="space-y-3">
          {pool!.shipments.length === 0 && <p className={cn(card, 'p-6 text-sm', muted)}>No shipments yet.</p>}
          {pool!.shipments.map((s) => (
            <div key={s.no} className={cn(card, 'p-4')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className={cn('flex flex-wrap items-center gap-2 text-sm font-semibold', strong)}>{s.no}<Pill s={s.status} /><span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-900 dark:text-violet-300">{s.platform}</span>{s.entity && <span className={cn('text-xs font-normal', muted)}>{s.entity}</span>}</p>
                  <p className={cn('mt-1 text-xs', muted)}>{[s.po && `PO ${s.po}`, s.invoiceNo && `Invoice ${s.invoiceNo}`, s.ewayBill && `E-way ${s.ewayBill}`, s.shipTo && `to ${s.shipTo}`, s.appointmentDate && `appointment ${day(s.appointmentDate)} ${s.appointmentTime}`].filter(Boolean).join(' · ')}</p>
                  <p className={cn('mt-0.5 text-xs', muted)}>{[s.plannedOn && `planned ${day(s.plannedOn)}`, s.dispatchedOn && `dispatched ${day(s.dispatchedOn)}`, s.deliveredOn && `delivered ${day(s.deliveredOn)}`, s.grnNo && `GRN ${s.grnNo}`, s.createdBy && `by ${s.createdBy}`].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {s.status === 'PLANNED' && <><button className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Cancel ${s.no}? Its ${n(s.units)} units become free again.`)) run({ action: 'cancel', no: s.no }, 'Plan cancelled. Stock is free again.'); }}>Cancel</button><button className={primary} onClick={() => setDialog({ kind: 'dispatch', s })}><Truck className="h-4 w-4" />Mark dispatched</button></>}
                  {s.status === 'DISPATCHED' && <button className={primary} onClick={() => setDialog({ kind: 'deliver', s })}><PackageCheck className="h-4 w-4" />Enter delivery GRN</button>}
                </div>
              </div>
              <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-violet-900/20">
                {s.lines.map((l) => <li key={l.code} className="flex flex-wrap justify-between gap-2 py-1.5"><span className={td.replace('px-3 py-2.5 ', '')}>{l.name || l.code} <span className={cn('text-xs', muted)}>{l.code}</span></span><span className={cn('font-medium', strong)}>{n(l.planned)}{l.received != null && <span className={cn('ml-2 text-xs font-normal', l.received < l.dispatched ? 'text-red-600' : 'text-emerald-700')}>received {n(l.received)}</span>}</span></li>)}
              </ul>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><Docs s={s} base={`${API}/file`} /><span className={cn('text-xs', muted)}>{n(s.units)} units{s.notes && ` · ${s.notes}`}</span></div>
            </div>
          ))}
        </div>
      )}

      {tab === 'inwards' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className={cn('text-sm', muted)}>The client creates a shipment to the warehouse; when it arrives, “Receive” enters the GRN and puts it into stock.</p><button className={ghost} onClick={() => setDialog({ kind: 'expect' })}><Plus className="h-4 w-4" />Shipment on its way in</button></div>
          {pool!.inwards.length === 0 && <p className={cn(card, 'p-6 text-sm', muted)}>Nothing has come in yet. Use “Receive stock” when it does.</p>}
          {pool!.inwards.map((w) => (
            <div key={w.no} className={cn(card, 'p-4')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className={cn('flex items-center gap-2 text-sm font-semibold', strong)}>{w.no}<Pill s={w.status} /></p>
                  <p className={cn('mt-1 text-xs', muted)}>{[w.supplier, w.invoiceNo && `Invoice ${w.invoiceNo}`, w.expectedOn && `expected ${day(w.expectedOn)}`, w.receivedOn && `received ${day(w.receivedOn)}`, w.grnNo && `GRN ${w.grnNo}`, w.transporter, w.tracking && `LR ${w.tracking}`, w.createdBy && `created by ${w.createdBy}`, w.notes].filter(Boolean).join(' · ')}</p>
                  {w.file && <a href={`${API}/file?no=${encodeURIComponent(w.no)}&kind=inward-invoice`} target="_blank" rel="noopener" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-violet-200"><FileText className="h-3.5 w-3.5" />Invoice copy</a>}</div>
                {w.status === 'EXPECTED' && <div className="flex flex-wrap gap-2"><button className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Cancel ${w.no}? It will no longer show as on the way.`)) run({ action: 'inward-cancel', no: w.no }, 'Shipment to the warehouse cancelled.'); }}>Cancel</button><button className={primary} onClick={() => setDialog({ kind: 'receive', inward: w })}><PackageCheck className="h-4 w-4" />Receive (enter GRN)</button></div>}
              </div>
              <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-violet-900/20">{w.lines.map((l) => <li key={l.code} className="flex justify-between gap-2 py-1.5"><span className="text-gray-700 dark:text-violet-200">{l.name || l.code} <span className={cn('text-xs', muted)}>{l.code}{l.platform && ` · for ${l.platform}`}</span></span><span className={cn('font-medium', strong)}>{n(l.invoiced)} invoiced{w.status === 'RECEIVED' && ` · ${n(l.received)} received${l.unsellable ? ` (${n(l.unsellable)} unsellable)` : ''}`}</span></li>)}</ul>
            </div>
          ))}
        </div>
      )}

      {tab === 'daily' && (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className={cn('max-w-3xl text-sm', muted)}>Orders sent out each day that are not shipment plans. Easy Ship comes off Amazon’s stock, Website off D2C and CRED off CRED. Website orders arrive from Shiprocket and are confirmed a day at a time below.</p><button className={primary} onClick={() => setDialog({ kind: 'daily' })}><Plus className="h-4 w-4" />Record a dispatch</button></div>
          <DispatchDashboard pool={pool!} today={today()} connected={!!state.shiprocket} />
          <Section title="Waiting to confirm" hint="Pulled orders take no stock until their day is confirmed here.">
            <PulledOrders pool={pool!} connected={!!state.shiprocket} admin={state.admin} busy={busy} run={run} pickups={state.pickups ?? []} onChanged={load} />
          </Section>
          <Section title="Day by day" hint="Units and orders per channel for each day with a dispatch (last 31 such days).">
            <DailyTable dispatches={pool!.dispatches} />
          </Section>
          <Section title="Every entry" hint="Each recorded or confirmed dispatch, one line per product, newest first. “Take back” undoes an entry made by mistake: the stock returns.">
            {pool!.dispatches.length === 0 ? <p className={cn(card, 'p-6 text-center text-sm', muted)}>No entries yet. Use “Record a dispatch”, or confirm a day of pulled orders above.</p> : (
              <div className={cn(card, 'overflow-x-auto')}>
                <table className="w-full min-w-[720px]">
                <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Date</th><th className={th}>Channel</th><th className={th}>Product</th><th className={cn(th, 'text-right')}>Units</th><th className={th}>Entry</th></tr></thead>
                <tbody>{pool!.dispatches.slice(0, 200).map((d) => <tr key={d.id} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20"><td className={cn(td, 'whitespace-nowrap')}>{day(d.date)}</td><td className={td}>{d.channel}{d.entity && <span className={cn('block text-xs', muted)}>{d.entity}</span>}</td><td className={td}>{d.name || d.code} <span className={cn('text-xs', muted)}>{d.code}</span></td><td className={cn(td, 'text-right font-medium', strong)}>{n(d.qty)}</td><td className={cn(td, 'text-xs', muted)}>{d.reversed ? <span className="mr-1 rounded bg-gray-100 px-1.5 py-0.5 text-gray-600 dark:text-gray-400">Taken back</span> : null}{d.id.split('/')[0]} · {d.by}{d.note && ` · ${d.note}`}{!d.reversed && d.id.endsWith('/1') && <button className="ml-2 text-red-600 hover:underline" disabled={busy} onClick={() => { const no = d.id.split('/')[0]; if (window.confirm(`Take back ${no}? Its stock returns to the warehouse and to ${d.platform}. Pulled orders it confirmed go back to waiting.`)) run({ action: 'reverse-daily', no }, `${no} taken back.`); }}>Take back</button>}</td></tr>)}</tbody>
              </table>
                {pool!.dispatches.length > 200 && <p className={cn('px-3 py-2 text-xs', muted)}>Showing the newest 200 of {n(pool!.dispatches.length)} lines.</p>}
              </div>
            )}
          </Section>
        </div>
      )}

      {tab === 'logins' && (
        <div className={cn(card, 'p-5')}>
          <p className={cn('text-sm', muted)}>Each client contact sees and books only for the platforms ticked here. No tick means all platforms. Preview <a className="font-medium text-brand underline dark:text-violet-200" href={`/client/warehouse?as=${state.clientId}`} target="_blank" rel="noopener">what they see</a> (admins).</p>
          <AddLogin busy={busy} onGo={(name, email) => run({ action: 'login-add', name, email }, `Login added for ${email}. An email with the link to choose a password has been sent.`)} />
          {(state.pocs ?? []).length === 0 ? <p className={cn('mt-4 text-sm', strong)}>No client logins yet.</p> : (
            <ul className="mt-4 divide-y divide-gray-100 dark:divide-violet-900/20">
              {state.pocs!.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div><p className={cn('text-sm font-medium', strong)}>{p.name}{!p.isActive && <span className={cn('ml-2 text-xs font-normal', muted)}>switched off</span>}</p><p className={cn('text-xs', muted)}>{p.email}</p></div>
                  <div className="flex flex-wrap items-center gap-3">{pool!.platforms.map((pl) => <label key={pl} className="inline-flex items-center gap-1.5 text-sm text-gray-700 dark:text-violet-200"><input type="checkbox" disabled={busy} checked={p.platforms.includes(pl)} onChange={(e) => run({ action: 'poc', id: p.id, platforms: e.target.checked ? [...p.platforms, pl] : p.platforms.filter((x) => x !== pl) }, 'Saved.')} />{pl}</label>)}<button className={ghost} disabled={busy || !p.isActive} onClick={() => run({ action: 'login-invite', id: p.id }, `Invite sent to ${p.email}.`)}>Send invite</button><button className={ghost} disabled={busy} onClick={() => run({ action: 'login-switch', id: p.id, on: !p.isActive }, p.isActive ? 'Login switched off.' : 'Login switched on.')}>{p.isActive ? 'Switch off' : 'Switch on'}</button></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {dialog?.kind === 'book' && <Dialog wide title="Book a shipment" onClose={() => setDialog(null)}><BookShipment items={pool!.items} platforms={pool!.platforms} entities={pool!.entities} endpoint={API} onCancel={() => setDialog(null)} onDone={(no) => { toast.success(`${no} booked. Its stock is blocked.`); setDialog(null); setTab('shipments'); load(); }} /></Dialog>}
      {dialog?.kind === 'move' && <MoveStock pool={pool!} item={dialog.item} busy={busy} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'damage' && <MarkDamaged pool={pool!} item={dialog.item} busy={busy} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'inspect' && <Inspect pool={pool!} item={dialog.item} bucket={dialog.bucket} busy={busy} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'return' && <RecordReturn pool={pool!} busy={busy} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'product' && <Dialog wide title={dialog.item ? `Product · ${dialog.item.name}` : 'New product'} onClose={() => setDialog(null)}><ProductForm endpoint={API} item={dialog.item} brands={[...new Set(pool!.items.map((i) => i.brand).filter(Boolean))]} onCancel={() => setDialog(null)} onDone={(p) => { toast.success(dialog.item ? 'Product saved.' : `${p.code} added.`); setDialog(null); load(); }} /></Dialog>}
      {dialog?.kind === 'dispatch' && <Dispatch s={dialog.s} busy={busy} onClose={() => setDialog(null)} onGo={(v) => run({ action: 'dispatch', no: dialog.s.no, ...v }, `${dialog.s.no} dispatched.`)} />}
      {dialog?.kind === 'deliver' && <Deliver s={dialog.s} busy={busy} onClose={() => setDialog(null)} onGo={(v, file) => run({ action: 'deliver', no: dialog.s.no, ...v }, `Delivery GRN saved for ${dialog.s.no}.`, { grn: file })} />}
      {dialog?.kind === 'expect' && <Dialog wide title="Shipment on its way to the warehouse" onClose={() => setDialog(null)}><SendStock items={pool!.items} entities={pool!.entities} platforms={pool!.platforms} brands={[...new Set(pool!.items.map((i) => i.brand).filter(Boolean))]} endpoint={API} needInvoice={false} onCancel={() => setDialog(null)} onDone={(no) => { toast.success(`${no} created. Receive it when it arrives.`); setDialog(null); setTab('inwards'); load(); }} /></Dialog>}
      {dialog?.kind === 'daily' && <Daily platforms={pool!.platforms} items={pool!.items} entities={pool!.entities} busy={busy} onClose={() => setDialog(null)} onGo={async (v) => { if (await run({ action: 'daily', ...v }, 'Dispatch recorded. Stock updated.')) setTab('daily'); }} />}
      {dialog?.kind === 'receive' && <Receive inward={dialog.inward} platforms={pool!.platforms} items={pool!.items} busy={busy} onClose={() => setDialog(null)} onGo={(v) => run({ action: 'receive', ...v }, 'Stock received.')} />}
    </div>
  );

}

function Setup({ busy, onGo }: { busy: boolean; onGo: (f: File) => void }) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="mt-2 space-y-4 text-sm text-gray-700 dark:text-violet-200">
      <p>Upload the starting workbook (<b>Backbone_WMS_Database_Jins_Nibit_Brandex.xlsx</b>). The Desk turns it into a Google Sheet in the connected Google Drive, in the folder “Backbone Desk – Warehouse”, and keeps every movement there from then on.</p>
      <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-2 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5" />
      <button className={primary} disabled={!file || busy} onClick={() => file && onGo(file)}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Create the database</button>
    </div>
  );
}

function AddLogin({ busy, onGo }: { busy: boolean; onGo: (name: string, email: string) => Promise<boolean> }) {
  const [name, setName] = useState(''), [email, setEmail] = useState('');
  return (
    <div className="mt-4 flex flex-wrap items-end gap-2">
      <label className="block"><span className={label}>Name</span><input className={cn(input, 'w-48')} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block"><span className={label}>Email</span><input type="email" className={cn(input, 'w-64')} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <button className={primary} disabled={busy || !name.trim() || !email.trim()} onClick={async () => { if (await onGo(name, email)) { setName(''); setEmail(''); } }}>Add client login</button>
    </div>
  );
}

function Dispatch({ s, busy, onClose, onGo }: { s: Shipment; busy: boolean; onClose: () => void; onGo: (v: { date: string; transporter: string; vehicle: string }) => void }) {
  const [v, setV] = useState({ date: today(), transporter: s.transporter, vehicle: s.vehicle });
  return (
    <Dialog title={`Dispatch ${s.no}`} onClose={onClose}>
      <p className={cn('mb-3 text-sm', muted)}>{n(s.units)} units leave the warehouse for {s.platform}. This takes them off the stock.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Date</span><input type="date" max={today()} className={input} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="block"><span className={label}>Transporter</span><input className={input} value={v.transporter} onChange={(e) => setV({ ...v, transporter: e.target.value })} /></label>
        <label className="block"><span className={label}>Vehicle no.</span><input className={input} value={v.vehicle} onChange={(e) => setV({ ...v, vehicle: e.target.value })} /></label>
      </div>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Close</button><button className={primary} disabled={busy} onClick={() => onGo(v)}>Mark dispatched</button></div>
    </Dialog>
  );
}

function Deliver({ s, busy, onClose, onGo }: { s: Shipment; busy: boolean; onClose: () => void; onGo: (v: { date: string; grnNo: string; received: Record<string, number>; notes: string }, file: File | null) => void }) {
  const [date, setDate] = useState(today()), [grnNo, setGrnNo] = useState(''), [notes, setNotes] = useState(''), [file, setFile] = useState<File | null>(null);
  const [got, setGot] = useState<Record<string, string>>(Object.fromEntries(s.lines.map((l) => [l.code, String(l.dispatched)])));
  return (
    <Dialog wide title={`Delivery GRN · ${s.no}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Delivered on</span><input type="date" min={s.dispatchedOn} max={today()} className={input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block"><span className={label}>GRN number *</span><input className={input} value={grnNo} onChange={(e) => setGrnNo(e.target.value)} /></label>
        <label className="block"><span className={label}>GRN copy</span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv" className="block w-full text-sm file:mr-2 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      </div>
      <table className="mt-4 w-full"><thead><tr><th className={th}>Product</th><th className={cn(th, 'text-right')}>Dispatched</th><th className={cn(th, 'text-right')}>Received</th></tr></thead>
        <tbody>{s.lines.map((l) => <tr key={l.code}><td className={td}>{l.name || l.code}</td><td className={cn(td, 'text-right')}>{n(l.dispatched)}</td><td className={cn(td, 'text-right')}><input aria-label={`Received ${l.code}`} type="number" min={0} max={l.dispatched} className={cn(input, 'ml-auto w-28 text-right')} value={got[l.code] ?? ''} onChange={(e) => setGot({ ...got, [l.code]: e.target.value })} /></td></tr>)}</tbody></table>
      <label className="mt-3 block"><span className={label}>Notes (shortage, damage)</span><input className={input} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Close</button><button className={primary} disabled={busy || !grnNo.trim()} onClick={() => onGo({ date, grnNo, notes, received: Object.fromEntries(Object.entries(got).map(([k, x]) => [k, Math.floor(Number(x)) || 0])) }, file)}>Save GRN</button></div>
    </Dialog>
  );
}

function Receive({ inward, platforms, items, busy, onClose, onGo }: { inward: Inward | null; platforms: string[]; items: ItemStock[]; busy: boolean; onClose: () => void; onGo: (v: Record<string, unknown>) => void }) {
  const [v, setV] = useState({ supplier: inward?.supplier ?? '', invoiceNo: inward?.invoiceNo ?? '', invoiceDate: inward?.invoiceDate ?? '', date: today(), grnNo: '', notes: '' });
  const [lines, setLines] = useState<{ code: string; invoiced: string; received: string; unsellable: string; platform: string }[]>(inward ? inward.lines.map((l) => ({ code: l.code, invoiced: String(l.invoiced), received: String(l.invoiced), unsellable: '0', platform: l.platform })) : [{ code: '', invoiced: '', received: '', unsellable: '0', platform: '' }]);
  const edit = (i: number, k: string, x: string) => setLines((p) => p.map((l, j) => (j === i ? { ...l, [k]: x } : l)));
  return (
    <Dialog wide title={inward ? `Receive ${inward.no}` : 'Receive stock (inward GRN)'} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Supplier</span><input className={input} disabled={!!inward} value={v.supplier} onChange={(e) => setV({ ...v, supplier: e.target.value })} /></label>
        <label className="block"><span className={label}>Invoice number</span><input className={input} disabled={!!inward} value={v.invoiceNo} onChange={(e) => setV({ ...v, invoiceNo: e.target.value })} /></label>
        <label className="block"><span className={label}>Received on</span><input type="date" max={today()} className={input} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="block"><span className={label}>GRN number</span><input className={input} value={v.grnNo} onChange={(e) => setV({ ...v, grnNo: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className={label}>Notes</span><input className={input} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
      </div>
      <div className="mt-4 space-y-2">
        <div className={cn('grid grid-cols-[1fr_8rem_5.5rem_5.5rem_5.5rem] gap-2 text-xs uppercase tracking-wide', muted)}><span>Product</span><span>Good units to</span><span>Invoiced</span><span>Received</span><span>Damaged</span></div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem_5.5rem_5.5rem_5.5rem] gap-2">
            <select aria-label="Product" className={input} value={l.code} onChange={(e) => edit(i, 'code', e.target.value)}><option value="">Choose a product…</option>{items.map((c) => <option key={c.code} value={c.code}>{c.name} · {c.code}</option>)}</select>
            <select aria-label="Good units to" className={input} value={l.platform} onChange={(e) => edit(i, 'platform', e.target.value)}><option value="">Not allocated</option>{platforms.map((p) => <option key={p}>{p}</option>)}</select>
            {(['invoiced', 'received', 'unsellable'] as const).map((k) => <input key={k} aria-label={k} type="number" min={0} className={input} value={l[k]} onChange={(e) => edit(i, k, e.target.value)} />)}
          </div>
        ))}
        <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline dark:text-violet-200" onClick={() => setLines((p) => [...p, { code: '', invoiced: '', received: '', unsellable: '0', platform: '' }])}><Plus className="h-4 w-4" />Add another product</button>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>Good units go into the chosen platform location (as the client asked when creating the shipment), or stay “not allocated”. Damaged units go to Damaged · that platform.</p>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Close</button><button className={primary} disabled={busy} onClick={() => onGo({ ...v, inwardNo: inward?.no ?? '', lines: lines.filter((l) => l.code).map((l) => ({ code: l.code, platform: l.platform, invoiced: Math.floor(Number(l.invoiced)) || 0, received: Math.floor(Number(l.received)) || 0, unsellable: Math.floor(Number(l.unsellable)) || 0 })) })}>Save</button></div>
    </Dialog>
  );
}

function Daily({ platforms, items, entities, busy, onClose, onGo }: { platforms: string[]; items: ItemStock[]; entities: string[]; busy: boolean; onClose: () => void; onGo: (v: Record<string, unknown>) => void }) {
  const [v, setV] = useState({ date: today(), channel: 'Easy Ship', entity: '', orders: '', note: '' });
  const [lines, setLines] = useState<{ code: string; qty: string }[]>([{ code: '', qty: '' }]);
  const platform = channelPlatform(platforms, v.channel);
  const free = (code: string) => Math.max(Math.min(items.find((i) => i.code === code)?.platforms[platform]?.free ?? 0, items.find((i) => i.code === code)?.onHand ?? 0), 0);
  const choices = items.filter((i) => (i.platforms[platform]?.free ?? 0) > 0 && i.onHand > 0);
  const edit = (i: number, k: 'code' | 'qty', x: string) => setLines((p) => p.map((l, j) => (j === i ? { ...l, [k]: x } : l)));
  const total = lines.reduce((t, l) => t + (l.code ? Math.floor(Number(l.qty)) || 0 : 0), 0);
  const over = lines.some((l) => l.code && (Math.floor(Number(l.qty)) || 0) > free(l.code));
  return (
    <Dialog wide title="Record a daily dispatch" onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block"><span className={label}>Date</span><input type="date" max={today()} className={input} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="block"><span className={label}>Channel</span><select className={input} value={v.channel} onChange={(e) => { setV({ ...v, channel: e.target.value }); setLines([{ code: '', qty: '' }]); }}>{Object.keys(CHANNELS).map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="block"><span className={label}>Company</span><select className={input} value={v.entity} onChange={(e) => setV({ ...v, entity: e.target.value })}><option value="">Not set</option>{entities.map((e) => <option key={e}>{e}</option>)}</select></label>
        <label className="block"><span className={label}>Orders</span><input type="number" min={0} className={input} value={v.orders} onChange={(e) => setV({ ...v, orders: e.target.value })} /></label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>{v.channel} uses the stock allocated to <b className={strong}>{platform}</b>. Only products with free stock there are listed.</p>
      <div className="mt-3 space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem] gap-2">
            <select aria-label="Product" className={input} value={l.code} onChange={(e) => edit(i, 'code', e.target.value)}><option value="">Choose a product…</option>{choices.map((c) => <option key={c.code} value={c.code}>{c.name} · {c.code} · {n(free(c.code))} free</option>)}</select>
            <input aria-label="Units" type="number" min={1} max={l.code ? free(l.code) : undefined} className={cn(input, l.code && (Math.floor(Number(l.qty)) || 0) > free(l.code) && 'border-red-400')} value={l.qty} onChange={(e) => edit(i, 'qty', e.target.value)} />
          </div>
        ))}
        <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline dark:text-violet-200" onClick={() => setLines((p) => [...p, { code: '', qty: '' }])}><Plus className="h-4 w-4" />Add another product</button>
      </div>
      <label className="mt-3 block"><span className={label}>Note</span><input className={input} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></label>
      {choices.length === 0 && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No product has free stock for {platform}. Allocate stock to {platform} first (Stock by platform → Allocate).</p>}
      <div className="mt-4 flex items-center justify-end gap-2"><span className={cn('mr-auto text-sm', muted)}>{n(total)} units leave the warehouse</span><button className={ghost} onClick={onClose}>Close</button><button className={primary} disabled={busy || total < 1 || over} onClick={() => onGo({ ...v, orders: Math.floor(Number(v.orders)) || 0, lines: lines.filter((l) => l.code).map((l) => ({ code: l.code, qty: Math.floor(Number(l.qty)) || 0 })) })}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Record dispatch</button></div>
    </Dialog>
  );
}
