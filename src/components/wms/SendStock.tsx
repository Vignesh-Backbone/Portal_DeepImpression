'use client';

import { useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { postForm } from '@/components/wms/BookShipment';
import { ProductForm } from '@/components/wms/ProductForm';

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#2B246D] dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const NEW = '__new__';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';

/**
 * A shipment of new stock to the Backbone warehouse: who sends it, the invoice, and the products and quantities.
 * It adds no stock by itself: the warehouse team enters the inward GRN when it arrives, and that puts it into stock.
 */
export function SendStock({ items: given, entities, platforms = [], brands = [], endpoint, needInvoice, onDone, onCancel }: { items: { code: string; name: string }[]; entities: string[]; platforms?: string[]; brands?: string[]; endpoint: string; needInvoice: boolean; onDone: (no: string) => void; onCancel?: () => void }) {
  const [items, setItems] = useState(given), [adding, setAdding] = useState<number | null>(null);
  const [f, setF] = useState({ supplier: entities.length === 1 ? entities[0] : '', invoiceNo: '', invoiceDate: '', ewayBill: '', transporter: '', tracking: '', expectedOn: '', notes: '' });
  const blank = { code: '', qty: '', boxes: '', platform: platforms.length === 1 ? platforms[0] : '' };
  const [lines, setLines] = useState<{ code: string; qty: string; boxes: string; platform: string }[]>([blank]);
  const [invoice, setInvoice] = useState<File | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const edit = (i: number, k: 'code' | 'qty' | 'boxes' | 'platform', v: string) => setLines((p) => p.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const cols = platforms.length ? 'grid-cols-[1fr_9rem_6rem_5rem_2rem]' : 'grid-cols-[1fr_6rem_5rem_2rem]';
  const total = lines.reduce((t, l) => t + (l.code ? Math.floor(Number(l.qty)) || 0 : 0), 0);

  const submit = async () => {
    setError(''); setBusy(true);
    try {
      const r = await postForm(endpoint, { action: 'expect', ...f, lines: lines.filter((l) => l.code).map((l) => ({ code: l.code, qty: Math.floor(Number(l.qty)) || 0, boxes: Math.floor(Number(l.boxes)) || 0, platform: l.platform })) }, { invoice });
      onDone(r.no ?? '');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Sent by (company) *</span><select className={input} value={f.supplier} onChange={set('supplier')}><option value="">Choose…</option>{entities.map((e) => <option key={e}>{e}</option>)}</select></label>
        <label className="block"><span className={label}>Invoice number *</span><input className={input} value={f.invoiceNo} onChange={set('invoiceNo')} /></label>
        <label className="block"><span className={label}>Invoice date</span><input type="date" className={input} value={f.invoiceDate} onChange={set('invoiceDate')} /></label>
        <label className="block"><span className={label}>E-way bill number</span><input className={input} value={f.ewayBill} onChange={set('ewayBill')} /></label>
        <label className="block"><span className={label}>Transporter</span><input className={input} value={f.transporter} onChange={set('transporter')} /></label>
        <label className="block"><span className={label}>LR / tracking number</span><input className={input} value={f.tracking} onChange={set('tracking')} /></label>
        <label className="block"><span className={label}>Expected at the warehouse</span><input type="date" className={input} value={f.expectedOn} onChange={set('expectedOn')} /></label>
        <label className="block sm:col-span-2"><span className={label}>Invoice copy{needInvoice ? ' *' : ''}</span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv" className="block w-full text-sm file:mr-2 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5" onChange={(e) => setInvoice(e.target.files?.[0] ?? null)} /></label>
      </div>

      <div className="mt-4 space-y-2">
        <div className={`grid ${cols} gap-2 text-xs uppercase tracking-wide text-gray-500 dark:text-violet-300/55`}><span>Product</span>{platforms.length > 0 && <span>Stock for</span>}<span>Units</span><span>Boxes</span><span /></div>
        {lines.map((l, i) => (
          <div key={i} className={`grid ${cols} gap-2`}>
            <select aria-label="Product" className={input} value={l.code} onChange={(e) => { if (e.target.value === NEW) setAdding(i); else edit(i, 'code', e.target.value); }}><option value="">Choose a product…</option><option value={NEW}>+ New product (not in the list)</option>{items.map((c) => <option key={c.code} value={c.code}>{c.name} · {c.code}</option>)}</select>
            {platforms.length > 0 && <select aria-label="Stock for" className={input} value={l.platform} onChange={(e) => edit(i, 'platform', e.target.value)}><option value="">Not decided</option>{platforms.map((p) => <option key={p}>{p}</option>)}</select>}
            <input aria-label="Units" type="number" min={1} className={input} value={l.qty} onChange={(e) => edit(i, 'qty', e.target.value)} />
            <input aria-label="Boxes" type="number" min={0} className={input} value={l.boxes} onChange={(e) => edit(i, 'boxes', e.target.value)} />
            <button type="button" aria-label="Remove this product" disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, j) => j !== i))} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-white/10"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-[#2B246D] hover:underline dark:text-violet-200" onClick={() => setLines((p) => [...p, { ...blank, platform: p[p.length - 1]?.platform ?? blank.platform }])}><Plus className="h-4 w-4" />Add another product</button>
      </div>
      {adding !== null && (
        <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50/40 p-4 dark:border-violet-900/40 dark:bg-white/5">
          <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">New product</h3>
          <ProductForm endpoint={endpoint} brands={brands} onCancel={() => setAdding(null)} onDone={(p) => { setItems((x) => [...x, p]); edit(adding, 'code', p.code); setAdding(null); }} />
        </div>
      )}
      <label className="mt-3 block"><span className={label}>Notes</span><input className={input} value={f.notes} onChange={set('notes')} /></label>
      <p className="mt-3 text-xs text-gray-500 dark:text-violet-300/55">This tells the Backbone warehouse what is coming. The stock is added only when the warehouse team counts it in and enters the GRN. A product that is not in the list: choose “+ New product” and add its details first. “Stock for” is the platform location the good units go into at GRN.</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex items-center justify-end gap-2">
        <span className="mr-auto text-sm text-gray-600 dark:text-violet-200">{total.toLocaleString('en-IN')} units</span>
        {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100">Close</button>}
        <button type="button" disabled={busy || total < 1} onClick={submit} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B246D] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Create shipment to warehouse</button>
      </div>
    </div>
  );
}
