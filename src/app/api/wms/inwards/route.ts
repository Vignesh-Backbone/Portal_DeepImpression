import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { inwardSchema } from '@/lib/wms/rules';
import { clientExists, nextNumber, skusFor, WmsError } from '@/lib/wms/store';

export async function GET(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  const clientId = req.nextUrl.searchParams.get('clientId');
  if (!clientId) return bad('Pick a client.');
  const data = await prisma.wmsInward.findMany({ where: { clientId }, orderBy: { createdAt: 'desc' }, take: 300 });
  return NextResponse.json({ data });
}

/** Records stock that is on its way. Nothing is added to stock until the GRN. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireWms();
  if (error) return error;
  const parsed = inwardSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const d = parsed.data;
  try {
    if (!(await clientExists(d.clientId))) return bad('That client was not found.');
    const skus = await skusFor(d.clientId, d.lines.map((l) => l.skuId));
    const lines = d.lines.map((l) => ({ skuId: l.skuId, sku: skus.get(l.skuId)!.sku, name: skus.get(l.skuId)!.name, invoiced: l.invoiced, received: 0, damaged: 0 }));
    const data = await prisma.wmsInward.create({ data: {
      number: await nextNumber('IN'), clientId: d.clientId, invoiceNo: d.invoiceNo || null, invoiceDate: d.invoiceDate || null, invoiceValue: d.invoiceValue,
      supplier: d.supplier || null, transport: d.transport || null, expectedOn: d.expectedOn || null, notes: d.notes || null, lines,
      createdById: user.id, createdByName: user.name,
    } });
    return NextResponse.json({ data }, { status: 201 });
  } catch (e) {
    if (e instanceof WmsError) return bad(e.message);
    throw e;
  }
}
