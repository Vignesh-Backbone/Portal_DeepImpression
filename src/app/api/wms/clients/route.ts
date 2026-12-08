import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireWms } from '@/lib/wms/access';

/** Clients to pick from, with how many SKUs each keeps with us (warehousing clients first). */
export async function GET() {
  const { error } = await requireWms();
  if (error) return error;
  const [clients, counts] = await Promise.all([
    prisma.client.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.wmsSku.groupBy({ by: ['clientId'], _count: { _all: true } }),
  ]);
  const n = new Map(counts.map((c) => [c.clientId, c._count._all]));
  const data = clients.map((c) => ({ ...c, skus: n.get(c.id) ?? 0 })).sort((a, b) => Number(b.skus > 0) - Number(a.skus > 0) || a.name.localeCompare(b.name));
  return NextResponse.json({ data });
}
