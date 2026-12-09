import { NextRequest, NextResponse } from 'next/server';
import { text, whole, fail, poolViewer, readForm } from '@/lib/wms/poolAccess';
import { bookShipment, cancelInward, cancelPlan, expectInward } from '@/lib/wms/poolStore';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** A client POC books a shipment plan (stock is blocked at once), cancels one that has not left yet, or creates a shipment of new stock to the Backbone warehouse. */
export async function POST(req: NextRequest) {
  const v = await poolViewer(null);
  if (!v.viewer) return NextResponse.json({ error: v.reason === 'signed-out' ? 'Please sign in again.' : 'Your login has no warehouse access.' }, { status: v.reason === 'signed-out' ? 401 : 403 });
  if (v.viewer.preview) return NextResponse.json({ error: 'This is a preview. Book shipments from the Warehouse page of the Desk.' }, { status: 403 });
  const { data, file } = await readForm(req);
  const by = `${v.viewer.name} (client)`;
  try {
    if (data.action === 'cancel') { await cancelPlan(by, text(data.no), v.platforms); return NextResponse.json({ data: { ok: true } }); }
    if (data.action === 'inward-cancel') { await cancelInward(by, text(data.no)); return NextResponse.json({ data: { ok: true } }); }
    if (data.action === 'expect') {
      const lines = Array.isArray(data.lines) ? data.lines.map((l) => { const x = l as Record<string, unknown>; return { code: text(x.code), qty: whole(x.qty), boxes: whole(x.boxes) }; }) : [];
      const no = await expectInward(by, { supplier: text(data.supplier), invoiceNo: text(data.invoiceNo), invoiceDate: text(data.invoiceDate), ewayBill: text(data.ewayBill), transporter: text(data.transporter), tracking: text(data.tracking), expectedOn: text(data.expectedOn), notes: text(data.notes, 500), lines }, await file('invoice'), true);
      return NextResponse.json({ data: { ok: true, no } });
    }
    if (data.action !== 'book') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    const lines = Array.isArray(data.lines) ? data.lines.map((l) => ({ code: text((l as { code?: unknown })?.code), qty: whole((l as { qty?: unknown })?.qty) })) : [];
    const no = await bookShipment(by, { platform: text(data.platform), entity: text(data.entity), po: text(data.po), invoiceNo: text(data.invoiceNo), invoiceDate: text(data.invoiceDate), ewayBill: text(data.ewayBill), appointmentId: text(data.appointmentId), appointmentDate: text(data.appointmentDate), appointmentTime: text(data.appointmentTime), shipTo: text(data.shipTo), notes: text(data.notes, 500), lines }, { plan: await file('plan'), invoice: await file('invoice'), eway: await file('eway') }, v.platforms);
    return NextResponse.json({ data: { ok: true, no } });
  } catch (e) { return fail(e); }
}
