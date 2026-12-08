import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { grnDeltas, grnSchema } from '@/lib/wms/rules';

type Line = { skuId: string; sku: string; name: string; invoiced: number; received: number; damaged: number };

/**
 * action "grn": the warehouse has counted the stock. Received units go into stock (damaged ones into damaged stock).
 * action "reject": the consignment was not accepted; stock is untouched.
 * Either can be done once, while the inward is still EXPECTED.
 */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireWms();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const row = await prisma.wmsInward.findUnique({ where: { id } });
  if (!row) return bad('Inward not found.', 404);
  if (row.status !== 'EXPECTED') return bad(`This inward is already ${row.status === 'RECEIVED' ? 'received' : 'rejected'}.`, 409);

  if (body?.action === 'reject') {
    const note = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
    if (!note) return bad('Say why it is rejected.');
    const claimed = await prisma.wmsInward.updateMany({ where: { id, status: 'EXPECTED' }, data: { status: 'REJECTED', grnNotes: note, grnByName: user.name, grnAt: new Date() } });
    if (claimed.count !== 1) return bad('Someone else just updated this inward.', 409);
    return NextResponse.json({ data: await prisma.wmsInward.findUnique({ where: { id } }) });
  }
  if (body?.action !== 'grn') return bad('Unknown action.');

  const parsed = grnSchema.safeParse(body);
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the counts.');
  const counted = new Map(parsed.data.lines.map((l) => [l.skuId, l]));
  const lines = (row.lines as Line[]).map((l) => ({ ...l, received: counted.get(l.skuId)?.received ?? 0, damaged: counted.get(l.skuId)?.damaged ?? 0 }));
  if (parsed.data.lines.some((l) => !lines.find((x) => x.skuId === l.skuId))) return bad('A counted SKU is not on this inward.');
  if (!lines.some((l) => l.received > 0)) return bad('Nothing was received. Reject the inward instead.');

  // Claim it first, so two people pressing GRN together cannot add the stock twice.
  const claimed = await prisma.wmsInward.updateMany({ where: { id, status: 'EXPECTED' }, data: { status: 'RECEIVED', lines, grnAt: new Date(), grnByName: user.name, grnNotes: parsed.data.notes || null } });
  if (claimed.count !== 1) return bad('Someone else just updated this inward.', 409);
  try {
    await prisma.wmsMove.createMany({ data: grnDeltas(lines).map((d) => ({
      clientId: row.clientId, skuId: d.skuId, date: parsed.data.date, type: 'GRN', good: d.good, damaged: d.damaged,
      refType: 'INWARD', refId: row.id, refNumber: row.number, note: row.invoiceNo ? `Invoice ${row.invoiceNo}` : null, byId: user.id, byName: user.name,
    })) });
  } catch (e) {
    await prisma.wmsInward.update({ where: { id }, data: { status: 'EXPECTED', grnAt: null, grnByName: null } }); // stock was not added: let them try again
    throw e;
  }
  return NextResponse.json({ data: await prisma.wmsInward.findUnique({ where: { id } }) });
}
