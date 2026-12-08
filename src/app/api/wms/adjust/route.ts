import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { adjustDelta, adjustSchema } from '@/lib/wms/rules';
import { assertInStock, skusFor, WmsError } from '@/lib/wms/store';

/** Opening stock, marking units damaged, or a stock correction after a count. Each one is a line in the ledger. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireWms();
  if (error) return error;
  const parsed = adjustSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const d = parsed.data;
  try {
    await skusFor(d.clientId, [d.skuId]);
    const delta = adjustDelta(d);
    if (d.kind === 'OPENING' && await prisma.wmsMove.findFirst({ where: { clientId: d.clientId, skuId: d.skuId }, select: { id: true } })) return bad('This SKU already has stock entries. Use a stock correction instead.', 409);
    await assertInStock(d.clientId, [{ skuId: d.skuId, ...delta }]);
    const data = await prisma.wmsMove.create({ data: { clientId: d.clientId, skuId: d.skuId, date: d.date, type: d.kind, good: delta.good, damaged: delta.damaged, note: d.note || null, byId: user.id, byName: user.name } });
    return NextResponse.json({ data }, { status: 201 });
  } catch (e) {
    if (e instanceof WmsError) return bad(e.message);
    throw e;
  }
}
