import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { bad, canApprovePayout, canEditMasters, requireRetail } from '@/lib/retail/access';
import { readWorkbook, type Grid } from '@/lib/retail/importMaster';

export const dynamic = 'force-dynamic';

/** Everything the Retail page needs to set up an order: brands with their products, partners, and what this person may do. */
export async function GET() {
  const { user, error } = await requireRetail();
  if (error) return error;
  const [brands, products, partners, clients] = await Promise.all([
    prisma.retailBrand.findMany({ orderBy: { name: 'asc' } }),
    prisma.retailProduct.findMany({ orderBy: [{ brandId: 'asc' }, { name: 'asc' }] }),
    prisma.retailPartner.findMany({ orderBy: { name: 'asc' } }),
    prisma.client.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return NextResponse.json({ data: { brands, products, partners, clients, canEdit: canEditMasters(user), canApprove: canApprovePayout(user) } });
}

/**
 * Loads the master workbook (the "RK World Internal Master" format): brands and their margins, and products.
 * Brands and products already in Desk are updated by name / SKU; nothing is deleted (switch a product off instead).
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (!canEditMasters(user)) return bad('Only Vineeth, Anju or Waseem can change the retail masters.', 403);
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return bad('Choose the master Excel file.');
  if (file.size > 5 * 1024 * 1024) return bad('The file is too big (5 MB at most).');
  let parsed: ReturnType<typeof readWorkbook>;
  try {
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
    const sheets: Record<string, Grid> = {};
    for (const n of wb.SheetNames) sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) as Grid;
    parsed = readWorkbook(sheets);
  } catch (e) {
    return bad(e instanceof Error ? e.message : 'Could not read that file.');
  }
  const ids = new Map<string, string>();
  let brandsNew = 0, productsNew = 0, productsUpdated = 0;
  for (const b of parsed.brands) {
    const existing = await prisma.retailBrand.findFirst({ where: { name: { equals: b.name, mode: 'insensitive' } } });
    const data = { legalName: b.legalName, rkMargin: b.rkMargin, commissionPct: b.commissionPct, commissionBase: b.commissionBase, ixdPerUnit: b.ixdPerUnit, defaultGst: b.defaultGst, updatedByName: user.name };
    const row = existing ? await prisma.retailBrand.update({ where: { id: existing.id }, data }) : await prisma.retailBrand.create({ data: { name: b.name, ...data } });
    if (!existing) brandsNew++;
    ids.set(b.name.toLowerCase(), row.id);
  }
  for (const p of parsed.products) {
    const brandId = ids.get(p.brand.toLowerCase())!;
    const data = { category: p.category, name: p.name, asin: p.asin, mrp: p.mrp, sellingPrice: p.sellingPrice, gstRate: p.gstRate, updatedByName: user.name };
    const existing = await prisma.retailProduct.findUnique({ where: { brandId_sku: { brandId, sku: p.sku } } });
    if (existing) { await prisma.retailProduct.update({ where: { id: existing.id }, data }); productsUpdated++; }
    else { await prisma.retailProduct.create({ data: { brandId, sku: p.sku, ...data } }); productsNew++; }
  }
  if (!(await prisma.retailPartner.count())) await prisma.retailPartner.create({ data: { name: 'RK World', paymentDays: 45 } });
  return NextResponse.json({ data: { brands: parsed.brands.length, brandsNew, productsNew, productsUpdated, skipped: parsed.skipped } });
}
