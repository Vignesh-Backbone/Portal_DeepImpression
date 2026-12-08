import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { skuSchema } from '@/lib/wms/rules';
import { clientExists } from '@/lib/wms/store';

export async function POST(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  const parsed = skuSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const d = parsed.data;
  if (!(await clientExists(d.clientId))) return bad('That client was not found.');
  if (await prisma.wmsSku.findFirst({ where: { clientId: d.clientId, sku: { equals: d.sku, mode: 'insensitive' } }, select: { id: true } })) return bad(`SKU ${d.sku} already exists for this client.`, 409);
  const data = await prisma.wmsSku.create({ data: { ...d, barcode: d.barcode || null, hsn: d.hsn || null, unit: d.unit || 'pcs' } });
  return NextResponse.json({ data }, { status: 201 });
}
