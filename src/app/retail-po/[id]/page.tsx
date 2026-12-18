/**
 * Backbone's purchase order to a brand: one standard format for every brand (Vineeth, 12 Dec 2026). The same SKUs and
 * quantities as the partner's PO, at Backbone's buying price (the master's brand price, IXD already taken off when
 * charged upfront). Print it or save it as PDF from the browser; the official number comes from Tally.
 */
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canUseRetail } from '@/lib/retail/access';
import { loadCompany } from '@/lib/company';
import { arr, obj } from '@/lib/retail/server';
import { r2, type RetailLine } from '@/lib/retail/math';
import { PrintButton } from './PrintButton';

export const dynamic = 'force-dynamic';

const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export default async function RetailPo(props: { params: Promise<{ id: string }> }) {
  const a = await requireAuth();
  if (a.error || !canUseRetail(a.user)) notFound();
  const { id } = await props.params;
  const o = await prisma.retailOrder.findUnique({ where: { id } });
  if (!o) notFound();
  const [brand, co] = await Promise.all([prisma.retailBrand.findUnique({ where: { id: o.brandId } }), loadCompany()]);
  const lines = arr<RetailLine>(o.lines);
  const po = obj<{ no: string; date: string }>(o.brandPo);
  const rows = lines.map((l) => {
    const rate = l.brandEx ?? 0, taxable = r2(rate * l.qty), gst = r2(taxable * l.gstRate);
    return { ...l, rate, taxable, gst, total: r2(taxable + gst) };
  });
  const sum = (k: 'taxable' | 'gst' | 'total' | 'qty') => r2(rows.reduce((s, r) => s + r[k], 0));
  const held = o.priceIssues > 0;
  const cell = 'border border-gray-300 px-2 py-1.5';

  return (
    <main className="mx-auto max-w-4xl bg-white p-8 text-[13px] text-gray-900 print:p-0">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <a href={`/retail?order=${o.id}`} className="text-sm text-violet-700 underline">Back to the order</a>
        <PrintButton />
      </div>
      {held && <p className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800 print:hidden">This order has price mismatches. Do not send this PO until a corrected partner PO is in.</p>}
      <header className="flex items-start justify-between border-b-2 border-gray-900 pb-3">
        <div>
          <h1 className="text-xl font-bold">{co.legalName}</h1>
          <p className="max-w-sm text-gray-600">{co.address}</p>
          <p>GSTIN: <b>{co.gstin}</b> · {co.phone}</p>
        </div>
        <div className="text-right">
          <h2 className="text-lg font-bold tracking-wide">PURCHASE ORDER</h2>
          <p>PO no: <b>{po?.no ?? '(Tally number)'}</b></p>
          <p>Date: <b>{po ? day(po.date) : day(new Date().toISOString().slice(0, 10))}</b></p>
          <p className="text-gray-600">Desk ref: {o.number}</p>
        </div>
      </header>
      <section className="mt-4 grid grid-cols-2 gap-6">
        <div>
          <p className="text-xs font-semibold uppercase text-gray-500">Supplier</p>
          <p className="font-semibold">{brand?.legalName || o.brandName}</p>
          {brand?.address && <p className="text-gray-600">{brand.address}</p>}
          <p>GSTIN: {brand?.gstin || '________________'}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-gray-500">Against</p>
          <p>{o.partnerName} PO <b>{o.partnerPoNo}</b> dated {day(o.partnerPoDate)}</p>
          <p>Delivery: {o.delivery === 'BRAND' ? `by the supplier to the ${o.partnerName} fulfilment centre, against the appointment Backbone shares` : 'to the Backbone warehouse'}</p>
        </div>
      </section>
      <table className="mt-5 w-full border-collapse">
        <thead className="bg-gray-100 text-left">
          <tr><th className={cell}>#</th><th className={cell}>SKU / ASIN</th><th className={cell}>Product</th><th className={`${cell} text-right`}>Qty</th><th className={`${cell} text-right`}>Rate (ex-GST)</th><th className={`${cell} text-right`}>Taxable</th><th className={`${cell} text-right`}>GST</th><th className={`${cell} text-right`}>Total</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.sku}-${i}`}>
              <td className={cell}>{i + 1}</td>
              <td className={cell}>{r.sku}{r.asin ? <><br /><span className="text-gray-500">{r.asin}</span></> : null}</td>
              <td className={cell}>{r.name ?? ''}</td>
              <td className={`${cell} text-right`}>{r.qty}</td>
              <td className={`${cell} text-right`}>{inr(r.rate)}</td>
              <td className={`${cell} text-right`}>{inr(r.taxable)}</td>
              <td className={`${cell} text-right`}>{inr(r.gst)} <span className="text-gray-500">({Math.round(r.gstRate * 100)}%)</span></td>
              <td className={`${cell} text-right`}>{inr(r.total)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className={cell} colSpan={3}>Total</td><td className={`${cell} text-right`}>{sum('qty')}</td><td className={cell} />
            <td className={`${cell} text-right`}>{inr(sum('taxable'))}</td><td className={`${cell} text-right`}>{inr(sum('gst'))}</td><td className={`${cell} text-right`}>₹{inr(sum('total'))}</td>
          </tr>
        </tbody>
      </table>
      <section className="mt-5 space-y-1 text-gray-700">
        <p className="font-semibold text-gray-900">Terms</p>
        <p>1. Quantities and SKUs as above. Please confirm stock and the date it can be ready, within 2 working days.</p>
        <p>2. Rates are final and include the inbound (IXD) charge{brand?.ixdUpfront ? ' already deducted' : ''}. Backbone shares the appointment, its invoice and the e-way bill before dispatch.</p>
        <p>3. Payment: what {o.partnerName} pays against its GRN is passed on in proportion, within {brand?.payoutDays ?? 7} days of receipt. Shortages, damages and price support are adjusted against it and informed in writing.</p>
        <p>4. Please raise your invoice to {co.legalName} for the quantities accepted at the GRN.</p>
      </section>
      <footer className="mt-10 flex justify-end">
        <div className="text-center"><div className="h-12" /><p className="border-t border-gray-400 px-8 pt-1">For {co.legalName}</p></div>
      </footer>
    </main>
  );
}
