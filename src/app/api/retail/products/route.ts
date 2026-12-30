import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { bad, canEditMasters, requireRetail } from '@/lib/retail/access';

const schema = z.object({
  id: z.string().optional(),
  brandId: z.string().min(1),
  sku: z.string().trim().min(1, 'Give the SKU.').max(60),
  asin: z.string().trim().toUpperCase().max(20).nullish(),
  name: z.string().trim().max(200).nullish(),
  category: z.string().trim().max(100).nullish(),
  mrp: z.number().min(0).nullish(),
  sellingPrice: z.number().positive('The selling price must be above zero.'),
  gstRate: z.number().min(0).max(0.4).nullish(),
  active: z.boolean(),
});

/** Adds or changes a product of a brand (Vineeth, Anju or Waseem). */
export async function POST(req: NextRequest) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (!canEditMasters(user)) return bad('Only Vineeth, Anju, Prejith or Waseem can change the retail masters.', 403);
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const { id, ...d } = p.data;
  if (!(await prisma.retailBrand.findUnique({ where: { id: d.brandId }, select: { id: true } }))) return bad('That brand was not found.');
  const clash = await prisma.retailProduct.findFirst({ where: { brandId: d.brandId, sku: d.sku, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  if (clash) return bad('This brand already has a product with that SKU.');
  const data = { ...d, asin: d.asin || null, name: d.name || null, category: d.category || null, mrp: d.mrp ?? null, gstRate: d.gstRate ?? null, updatedByName: user.name };
  const row = id ? await prisma.retailProduct.update({ where: { id }, data }) : await prisma.retailProduct.create({ data });
  return NextResponse.json({ data: row });
}
