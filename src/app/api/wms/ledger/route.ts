import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';

/** The stock ledger: every movement, newest first. Optionally one SKU. */
export async function GET(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  const sp = req.nextUrl.searchParams, clientId = sp.get('clientId'), skuId = sp.get('skuId');
  if (!clientId) return bad('Pick a client.');
  const [moves, skus] = await Promise.all([
    prisma.wmsMove.findMany({ where: { clientId, ...(skuId ? { skuId } : {}) }, orderBy: { createdAt: 'desc' }, take: 500 }),
    prisma.wmsSku.findMany({ where: { clientId }, select: { id: true, sku: true, name: true } }),
  ]);
  const by = new Map(skus.map((s) => [s.id, s]));
  return NextResponse.json({ data: moves.map((m) => ({ ...m, sku: by.get(m.skuId)?.sku ?? '?', name: by.get(m.skuId)?.name ?? '' })) });
}
