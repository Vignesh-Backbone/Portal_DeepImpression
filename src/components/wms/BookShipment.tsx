'use client';

import { useMemo, useState } from 'react';
import { FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import type { ItemStock, Shipment } from '@/lib/wms/pool';

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#2B246D] dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';

export async function postForm<T = { ok: true; no?: string }>(url: string, payload: unknown, files: Record<string, File | null> = {}): Promise<T> {
  const form = new FormData();
  form.set('payload', JSON.stringify(payload));
  for (const [k, f] of Object.entries(files)) if (f) form.set(k, f);
  const res = await fetch(url, { method: 'POST', body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.');
  return json.data as T;
}

/** Books a shipment plan: products and quantities for one platform, with the plan, invoice and e-way bill attached. */
export function BookShipment({ items, platforms, entities, endpoint, onDone, onCancel }: { items: ItemStock[]; platforms: string[]; entities: string[]; endpoint: string; onDone: (no: string) => void; onCancel?: () => void }) {
  const [platform, setPlatform] = useState(platforms.length === 1 ? platforms[0] : '');
  const [f, setF] = useState({ entity: '', po: '', invoiceNo: '', invoiceDate: '', ewayBill: '', appointmentId: '', appointmentDate: '', appointmentTime: '', shipTo: '', notes: '' });
  const [lines, setLines] = useState<{ code: string; qty: string }[]>([{ code: '', qty: '' }]);
  const [files, setFiles] = useState<Record<string, File | null>>({ plan: null, invoice: null, eway: null });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const free = useMemo(() => new Map(items.map((i) => [i.code, i.platforms[platform]?.free ?? 0])), [items, platform]);
  const choices = useMemo(() => items.filter((i) => (free.get(i.code) ?? 0) > 0), [items, free]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const total = lines.reduce((t, l) => t + (Math.floor(Number(l.qty)) || 0), 0);

  const submit = async () => {
    setError(''); setBusy(true);
    try {
      const r = await postForm(endpoint, { action: 'book', platform, ...f, lines: lines.filter((l) => l.code).map((l) => ({ code: l.code, qty: Math.floor(Number(l.qty)) || 0 })) }, files);
      onDone(r.no ?? '');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Platform *</span>
          <select className={input} value={platform} onChange={(e) => { setPlatform(e.target.value); setLines([{ code: '', qty: '' }]); }}><option value="">Choose…</option>{platforms.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="block"><span className={label}>Billing company *</span>
          <select className={input} value={f.entity} onChange={set('entity')}><option value="">Choose…</option>{entities.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="block"><span className={label}>PO number</span><input className={input} value={f.po} onChange={set('po')} /></label>
        <label className="block"><span className={label}>Invoice number *</span><input className={input} value={f.invoiceNo} onChange={set('invoiceNo')} /></label>
        <label className="block"><span className={label}>Invoice date</span><input type="date" className={input} value={f.invoiceDate} onChange={set('invoiceDate')} /></label>
        <label className="block"><span className={label}>E-way bill number</span><input className={input} value={f.ewayBill} onChange={set('ewayBill')} /></label>
        <label className="block"><span className={label}>Appointment ID</span><input className={input} value={f.appointmentId} onChange={set('appointmentId')} /></label>
        <label className="block"><span className={label}>Appointment date</span><input type="date" className={input} value={f.appointmentDate} onChange={set('appointmentDate')} /></label>
        <label className="block"><span className={label}>Appointment time</span><input className={input} placeholder="e.g. 10:00 to 12:00" value={f.appointmentTime} onChange={set('appointmentTime')} /></label>
        <label className="block sm:col-span-3"><span className={label}>Ship to (warehouse / city)</span><input className={input} value={f.shipTo} onChange={set('shipTo')} /></label>
      </div>

      <div>
        <span className={label}>Products *</span>
        {!platform ? <p className="text-sm text-gray-500">Choose the platform first.</p> : choices.length === 0 ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No stock is free for {platform} right now. Ask Backbone to allocate stock to this platform.</p> : (
          <div className="space-y-2">
            {lines.map((l, i) => {
              const max = free.get(l.code) ?? 0, over = !!l.code && Number(l.qty) > max;
              return (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <select aria-label="Product" className={`${input} min-w-0 flex-1`} value={l.code} onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))}>
                    <option value="">Choose a product…</option>
                    {choices.filter((c) => c.code === l.code || !lines.some((x) => x.code === c.code)).map((c) => <option key={c.code} value={c.code}>{c.name} · {c.code} · {free.get(c.code)?.toLocaleString('en-IN')} free</option>)}
                  </select>
                  <input aria-label="Quantity" type="number" min={1} max={max || undefined} placeholder="Qty" className={`${input} w-28 ${over ? 'border-red-400' : ''}`} value={l.qty} onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                  {lines.length > 1 && <button type="button" aria-label="Remove product" onClick={() => setLines((p) => p.filter((_, j) => j !== i))} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><Trash2 className="h-4 w-4" /></button>}
                  {over && <p className="w-full text-xs text-red-600">Only {max.toLocaleString('en-IN')} free for {platform}.</p>}
                </div>
              );
            })}
            <button type="button" onClick={() => setLines((p) => [...p, { code: '', qty: '' }])} className="inline-flex items-center gap-1 text-sm font-medium text-[#2B246D] hover:underline dark:text-violet-200"><Plus className="h-4 w-4" />Add another product</button>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {([['plan', 'Shipment plan *'], ['invoice', 'Invoice *'], ['eway', 'E-way bill *']] as const).map(([k, name]) => (
          <label key={k} className="block"><span className={label}>{name}</span>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv" className="block w-full text-sm text-gray-700 file:mr-2 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm dark:text-violet-100" onChange={(e) => setFiles((p) => ({ ...p, [k]: e.target.files?.[0] ?? null }))} /></label>
        ))}
      </div>
      <label className="block"><span className={label}>Notes</span><input className={input} value={f.notes} onChange={set('notes')} /></label>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600 dark:text-violet-200/70">{total > 0 ? `${total.toLocaleString('en-IN')} units will be blocked for this shipment as soon as you book.` : 'PDF, image, Excel or CSV, up to 10 MB each.'}</p>
        <div className="flex gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-violet-100">Close</button>}
          <button type="button" disabled={busy} onClick={submit} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B246D] px-4 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Book shipment</button>
        </div>
      </div>
    </div>
  );
}

/** Links to the documents stored with a shipment. */
export const Docs = ({ s, base }: { s: Shipment; base: string }) => (
  <span className="flex flex-wrap gap-x-3 gap-y-1">
    {(['plan', 'invoice', 'eway', 'grn'] as const).filter((k) => s.files[k]).map((k) => <a key={k} href={`${base}${base.includes('?') ? '&' : '?'}no=${encodeURIComponent(s.no)}&kind=${k}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs font-medium text-[#2B246D] hover:underline dark:text-violet-200"><FileText className="h-3.5 w-3.5" />{{ plan: 'Plan', invoice: 'Invoice', eway: 'E-way bill', grn: 'GRN' }[k]}</a>)}
  </span>
);
