import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireWms } from '@/lib/wms/access';
import { skuSchema } from '@/lib/wms/rules';

/** Edit a SKU's details. Its code and client stay as they are, so the ledger keeps pointing at the same product. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { error } = await requireWms();
  if (error) return error;
  const row = await prisma.wmsSku.findUnique({ where: { id } });
  if (!row) return bad('SKU not found.', 404);
  const body = await req.json().catch(() => null);
  const parsed = skuSchema.safeParse({ ...body, clientId: row.clientId, sku: row.sku });
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const d = parsed.data;
  const data = await prisma.wmsSku.update({ where: { id }, data: { name: d.name, barcode: d.barcode || null, hsn: d.hsn || null, unit: d.unit || 'pcs', lowStock: d.lowStock, active: d.active } });
  return NextResponse.json({ data });
}
