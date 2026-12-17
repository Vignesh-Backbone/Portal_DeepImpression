'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { postForm } from '@/components/wms/BookShipment';
import type { ItemStock } from '@/lib/wms/pool';

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#2B246D] disabled:bg-gray-50 disabled:text-gray-500 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';

export interface NewProduct { code: string; name: string }

/**
 * A product in the warehouse master list, with its marketplace identities: ASIN, FSN, seller SKU, EAN, HSN.
 * New: the item code becomes the ASIN (else the FSN, else the seller SKU). Editing (Backbone only) keeps the code.
 */
export function ProductForm({ endpoint, item, brands = [], onDone, onCancel }: { endpoint: string; item?: ItemStock; brands?: string[]; onDone: (p: NewProduct) => void; onCancel: () => void }) {
  const isAsin = (c: string) => /^[A-Z0-9]{10}$/.test(c);
  const [f, setF] = useState({
    asin: item ? (isAsin(item.code) ? item.code : '') : '', fsn: item?.fsn ?? '', sellerSku: item?.sku ?? '', ean: item?.ean ?? '', hsn: item?.hsn ?? '',
    name: item?.name ?? '', brand: item?.brand ?? '', category: item?.category ?? '', mrp: item?.mrp != null ? String(item.mrp) : '', unitsPerBox: item?.unitsPerBox != null ? String(item.unitsPerBox) : '', reorder: item?.reorder ? String(item.reorder) : '',
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const submit = async () => {
    setError(''); setBusy(true);
    try {
      const r = await postForm(endpoint, item ? { action: 'item-edit', code: item.code, ...f } : { action: 'item-add', ...f });
      onDone({ code: item?.code ?? r.no ?? '', name: f.name.trim() });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block sm:col-span-2"><span className={label}>Product name *</span><input className={input} value={f.name} onChange={set('name')} placeholder="Salpido 22.5W 10k mAh Power Bank PV201" /></label>
        <label className="block"><span className={label}>Brand *</span><input className={input} list="wms-brands" value={f.brand} onChange={set('brand')} /><datalist id="wms-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist></label>
        <label className="block"><span className={label}>ASIN (Amazon)</span><input className={input} disabled={!!item} value={f.asin} onChange={set('asin')} placeholder="10 characters" /></label>
        <label className="block"><span className={label}>FSN (Flipkart)</span><input className={input} value={f.fsn} onChange={set('fsn')} placeholder="16 characters" /></label>
        <label className="block"><span className={label}>Seller SKU</span><input className={input} value={f.sellerSku} onChange={set('sellerSku')} placeholder="SAL-PV201" /></label>
        <label className="block"><span className={label}>EAN / barcode</span><input className={input} inputMode="numeric" value={f.ean} onChange={set('ean')} /></label>
        <label className="block"><span className={label}>HSN code</span><input className={input} inputMode="numeric" value={f.hsn} onChange={set('hsn')} /></label>
        <label className="block"><span className={label}>MRP (₹)</span><input type="number" min={0} step="0.01" className={input} value={f.mrp} onChange={set('mrp')} /></label>
        <label className="block"><span className={label}>Category</span><input className={input} value={f.category} onChange={set('category')} /></label>
        <label className="block"><span className={label}>Units per box</span><input type="number" min={1} className={input} value={f.unitsPerBox} onChange={set('unitsPerBox')} /></label>
        {item && <label className="block"><span className={label}>Reorder level</span><input type="number" min={0} className={input} value={f.reorder} onChange={set('reorder')} /></label>}
      </div>
      <p className="mt-3 text-xs text-gray-500 dark:text-violet-300/55">{item ? `The item code ${item.code} stays the same. Saving marks the product as checked.` : 'Give at least one of the ASIN, FSN or seller SKU. The product can be used in a shipment straight away; Backbone checks the details.'}</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-100">Close</button>
        <button type="button" disabled={busy || f.name.trim().length < 3 || !f.brand.trim()} onClick={submit} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B246D] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{item ? 'Save product' : 'Add product'}</button>
      </div>
    </div>
  );
}
