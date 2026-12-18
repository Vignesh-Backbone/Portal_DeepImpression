import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { arr, obj } from '@/lib/retail/server';
import { STAGE_FOR_BRAND, r2, type Appointment, type Discrepancy, type Payout, type Receipt, type RetailLine, type Stage } from '@/lib/retail/math';
import { Frame, Message } from '../Frame';
import { ConfirmStock } from './ConfirmStock';

export const dynamic = 'force-dynamic';

const day = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const rs = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const TONE: Partial<Record<Stage, string>> = { BRAND_CONFIRM: 'bg-amber-50 text-amber-800', PAYOUT: 'bg-sky-50 text-sky-800', CLOSED: 'bg-emerald-50 text-emerald-700', CANCELLED: 'bg-gray-100 text-gray-600' };

/**
 * The brand's retail orders through Backbone (RK World and other partners): our POs to them, what to confirm, the
 * appointments, the GRN, and what Backbone owes and has paid. Only the brand's own side: buying prices, never the
 * partner's price or Backbone's margin (Vineeth, 12 Dec 2026: "Brand has the visibility on Billing and Payments").
 */
export default async function ClientBillingPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const brands = await prisma.retailBrand.findMany({ where: { clientId: viewer.client.id }, select: { id: true } });
  const orders = brands.length ? await prisma.retailOrder.findMany({ where: { brandId: { in: brands.map((b) => b.id) }, stage: { notIn: ['PRICE_HOLD', 'BRAND_PO'] } }, orderBy: { createdAt: 'desc' }, take: 200 }) : [];
  const view = orders.map((o) => {
    const lines = arr<RetailLine>(o.lines), payouts = arr<Payout>(o.payouts);
    const value = r2(lines.reduce((s, l) => s + (l.grnQty ?? l.confirmedQty ?? l.qty) * (l.brandIncl ?? 0), 0));
    return {
      o, lines, payouts, value, paid: r2(payouts.filter((p) => p.status === 'PAID').reduce((s, p) => s + p.amount, 0)), due: r2(payouts.filter((p) => p.status !== 'PAID').reduce((s, p) => s + p.amount, 0)),
      po: obj<{ no: string; date: string }>(o.brandPo), grn: obj<{ date: string; no: string | null }>(o.grn), appts: arr<Appointment>(o.appointments), receipts: arr<Receipt>(o.receipts),
      notes: arr<Discrepancy>(o.discrepancies).filter((d) => d.shared),
    };
  });
  const open = view.filter((v) => v.o.stage !== 'CLOSED' && v.o.stage !== 'CANCELLED');
  const tiles: [string, string][] = [
    ['Open orders', String(open.length)], ['To confirm', String(view.filter((v) => v.o.stage === 'BRAND_CONFIRM').length)],
    ['Payable to you', rs(view.reduce((s, v) => s + v.due, 0))], ['Paid to you', rs(view.reduce((s, v) => s + v.paid, 0))],
  ];

  return (
    <Frame viewer={viewer} at="billing">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Retail orders, billing and payments</h1>
      <p className="mt-1 text-sm text-gray-600">Backbone&apos;s purchase orders to you for retail partners such as RK World, from the PO to your payment. You are paid within 7 days of the retailer paying Backbone, in proportion to what it paid.</p>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([l, v]) => <div key={l} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{v}</p></div>)}
      </div>
      {!view.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Your retail purchase orders from Backbone will show here.</p> : (
        <div className="mt-6 flex flex-col gap-4">
          {view.map((v) => (
            <section key={v.o.id} className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-base font-semibold text-gray-900">PO {v.po?.no ?? v.o.number}</h2>
                <span className="text-sm text-gray-500">{day(v.po?.date)} · for {v.o.partnerName}</span>
                <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${TONE[v.o.stage as Stage] ?? 'bg-violet-50 text-violet-800'}`}>{STAGE_FOR_BRAND[v.o.stage as Stage]}</span>
              </div>
              <table className="mt-3 w-full text-sm">
                <thead className="text-left text-xs uppercase text-gray-500"><tr><th className="py-1">SKU</th><th>Product</th><th className="text-right">Ordered</th><th className="text-right">Confirmed</th><th className="text-right">Received (GRN)</th><th className="text-right">Rate incl. GST</th></tr></thead>
                <tbody>{v.lines.map((l, i) => <tr key={`${l.sku}-${i}`} className="border-t border-gray-100"><td className="py-1.5">{l.sku}</td><td>{l.name}</td><td className="text-right">{l.qty}</td><td className="text-right">{l.confirmedQty ?? ''}</td><td className="text-right">{l.grnQty ?? ''}{l.damaged ? ` (${l.damaged} damaged)` : ''}</td><td className="text-right">{rs(l.brandIncl ?? 0)}</td></tr>)}</tbody>
              </table>
              <div className="mt-3 grid gap-2 text-sm text-gray-700 md:grid-cols-3">
                <p><b>Value:</b> {rs(v.value)}{v.o.invoice ? ' · Backbone invoice shared' : ''}{v.o.ewayBill ? ' · e-way bill shared' : ''}</p>
                <p><b>Delivery:</b> {v.appts.filter((a) => a.status !== 'CANCELLED').map((a) => `${day(a.date)} ${a.slot ?? ''} ${a.fc ?? ''} (${a.status.toLowerCase()})`).join('; ') || 'appointment to come'}</p>
                <p><b>GRN:</b> {v.grn ? `${day(v.grn.date)}${v.grn.no ? ` · ${v.grn.no}` : ''}` : 'awaited'}{v.receipts.length ? ` · retailer paid ${day(v.receipts[v.receipts.length - 1].date)}` : ''}</p>
              </div>
              {v.payouts.length > 0 && <p className="mt-2 text-sm text-gray-700"><b>Your payments:</b> {v.payouts.map((p) => `${rs(p.amount)} ${p.status === 'PAID' ? `paid ${day(p.paidOn)}${p.utr ? ` (UTR ${p.utr})` : ''}` : `due by ${day(p.dueOn)}`}`).join(' · ')}</p>}
              {v.notes.length > 0 && <div className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{v.notes.map((d) => <p key={d.id}>{d.kind.replace('_', ' ').toLowerCase()}{d.amount != null ? ` ${rs(d.amount)}` : ''}: {d.note}</p>)}</div>}
              {v.o.stage === 'BRAND_CONFIRM' && <ConfirmStock id={v.o.id} as={viewer.preview ? viewer.client.id : null} lines={v.lines.map((l) => ({ sku: l.sku, name: l.name, qty: l.qty }))} />}
            </section>
          ))}
        </div>
      )}
    </Frame>
  );
}
