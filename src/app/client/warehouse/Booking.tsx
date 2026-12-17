'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ItemStock } from '@/lib/wms/pool';
import { BookShipment, postForm } from '@/components/wms/BookShipment';
import { SendStock } from '@/components/wms/SendStock';
import { ProductForm } from '@/components/wms/ProductForm';

const API = '/api/client/warehouse';

/** The "Book a shipment" panel on the client's warehouse page. */
export function Booking({ items, platforms, entities, preview }: { items: ItemStock[]; platforms: string[]; entities: string[]; preview: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [done, setDone] = useState('');
  if (preview) return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The client books shipments here: products and quantities, with the shipment plan, invoice and e-way bill attached.</p>;
  return (
    <div>
      {done && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done} is booked and its stock is blocked for you. The Backbone warehouse team will dispatch it.</p>}
      {open ? <div className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="mb-4 text-base font-semibold text-gray-900">Book a shipment</h2><BookShipment items={items} platforms={platforms} entities={entities} endpoint={API} onCancel={() => setOpen(false)} onDone={(no) => { setDone(no); setOpen(false); router.refresh(); }} /></div>
        : <button onClick={() => { setOpen(true); setDone(''); }} className="rounded-lg bg-[#2B246D] px-4 py-2 text-sm font-medium text-white hover:opacity-90">Book a shipment</button>}
    </div>
  );
}

export function CancelPlan({ no, units }: { no: string; units: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return (
    <span>
      <button disabled={busy} onClick={async () => { if (!window.confirm(`Cancel ${no}? Its ${units.toLocaleString('en-IN')} units become free again.`)) return; setBusy(true); setError(''); try { await postForm(API, { action: 'cancel', no }); router.refresh(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }} className="rounded-lg border border-gray-200 px-3 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">Cancel plan</button>
      {error && <span role="alert" className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}

/** The "Send stock to the Backbone warehouse" panel: the client's team creates the shipment, Backbone enters the GRN when it arrives. */
export function Sending({ items, entities, platforms, brands, preview }: { items: { code: string; name: string }[]; entities: string[]; platforms: string[]; brands: string[]; preview: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [done, setDone] = useState('');
  if (preview) return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The client creates a shipment of new stock to the Backbone warehouse here: invoice, products and quantities.</p>;
  return (
    <div>
      {done && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done} is created. The Backbone warehouse team will enter the GRN when it arrives, and the stock is added then.</p>}
      {open ? <div className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="mb-4 text-base font-semibold text-gray-900">Send stock to the Backbone warehouse</h2><SendStock items={items} entities={entities} platforms={platforms} brands={brands} endpoint={API} needInvoice onCancel={() => setOpen(false)} onDone={(no) => { setDone(no); setOpen(false); router.refresh(); }} /></div>
        : <button onClick={() => { setOpen(true); setDone(''); }} className="rounded-lg border border-[#2B246D] px-4 py-2 text-sm font-medium text-[#2B246D] hover:bg-violet-50">Send stock to the warehouse</button>}
    </div>
  );
}

export function CancelInward({ no }: { no: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return (
    <span>
      <button disabled={busy} onClick={async () => { if (!window.confirm(`Cancel ${no}? It will no longer show as on the way.`)) return; setBusy(true); setError(''); try { await postForm(API, { action: 'inward-cancel', no }); router.refresh(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
      {error && <span role="alert" className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}

/** "Add a product" on the client's warehouse page: a new SKU in the master list, usable in a shipment at once. */
export function AddProduct({ brands, preview }: { brands: string[]; preview: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [done, setDone] = useState('');
  if (preview) return null;
  return (
    <div>
      {done && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done} is added. You can use it in a shipment to the warehouse now; Backbone checks the details.</p>}
      {open ? <div className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="mb-4 text-base font-semibold text-gray-900">Add a product</h2><ProductForm endpoint={API} brands={brands} onCancel={() => setOpen(false)} onDone={(p) => { setDone(`${p.name} (${p.code})`); setOpen(false); router.refresh(); }} /></div>
        : <button onClick={() => { setOpen(true); setDone(''); }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">Add a product</button>}
    </div>
  );
}
