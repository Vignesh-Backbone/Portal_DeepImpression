import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { levelsOf } from '@/lib/wms/store';

/** Every SKU of a client with its good and damaged stock, and what is on its way in. */
export async function GET(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  const clientId = req.nextUrl.searchParams.get('clientId');
  if (!clientId) return bad('Pick a client.');
  const [skus, levels, expected] = await Promise.all([
    prisma.wmsSku.findMany({ where: { clientId }, orderBy: { sku: 'asc' } }),
    levelsOf(clientId),
    prisma.wmsInward.findMany({ where: { clientId, status: 'EXPECTED' }, select: { lines: true } }),
  ]);
  const incoming = new Map<string, number>();
  for (const e of expected) for (const l of (Array.isArray(e.lines) ? e.lines : []) as { skuId?: string; invoiced?: number }[]) if (l?.skuId) incoming.set(l.skuId, (incoming.get(l.skuId) ?? 0) + (Number(l.invoiced) || 0));
  const data = skus.map((s) => {
    const l = levels.get(s.id) ?? { good: 0, damaged: 0 };
    return { ...s, good: l.good, damaged: l.damaged, incoming: incoming.get(s.id) ?? 0, low: s.active && s.lowStock != null && l.good <= s.lowStock };
  });
  return NextResponse.json({ data });
}
