import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { outDeltas, outwardSchema } from '@/lib/wms/rules';
import { assertInStock, clientExists, nextNumber, skusFor, WmsError } from '@/lib/wms/store';

export async function GET(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  const clientId = req.nextUrl.searchParams.get('clientId');
  if (!clientId) return bad('Pick a client.');
  const data = await prisma.wmsOutward.findMany({ where: { clientId }, orderBy: { createdAt: 'desc' }, take: 300 });
  return NextResponse.json({ data });
}

/** Stock going out. Refused if it would take any SKU below zero. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireWms();
  if (error) return error;
  const parsed = outwardSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const d = parsed.data;
  try {
    if (!(await clientExists(d.clientId))) return bad('That client was not found.');
    const skus = await skusFor(d.clientId, d.lines.map((l) => l.skuId));
    const deltas = outDeltas(d.lines);
    await assertInStock(d.clientId, deltas);
    const number = await nextNumber('OUT');
    const out = await prisma.wmsOutward.create({ data: {
      number, clientId: d.clientId, kind: d.kind, channel: d.channel || null, reference: d.reference || null, transport: d.transport || null, date: d.date, notes: d.notes || null,
      lines: d.lines.map((l) => ({ ...l, sku: skus.get(l.skuId)!.sku, name: skus.get(l.skuId)!.name })), createdById: user.id, createdByName: user.name,
    } });
    try {
      await prisma.wmsMove.createMany({ data: deltas.map((x) => ({
        clientId: d.clientId, skuId: x.skuId, date: d.date, type: d.kind, good: x.good, damaged: x.damaged,
        refType: 'OUTWARD', refId: out.id, refNumber: number, note: [d.channel, d.reference].filter(Boolean).join(' · ') || null, byId: user.id, byName: user.name,
      })) });
    } catch (e) {
      await prisma.wmsOutward.delete({ where: { id: out.id } }); // stock did not move: do not leave a dispatch that never happened
      throw e;
    }
    return NextResponse.json({ data: out }, { status: 201 });
  } catch (e) {
    if (e instanceof WmsError) return bad(e.message);
    throw e;
  }
}
