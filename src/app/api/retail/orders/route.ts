import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { bad, requireRetail } from '@/lib/retail/access';
import { checkAgainstMaster, derived, json, nextOrderNumber } from '@/lib/retail/server';
import { createNotification } from '@/lib/notifications';
import { lineInput } from '@/lib/retail/schemas';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { error } = await requireRetail();
  if (error) return error;
  const brandId = req.nextUrl.searchParams.get('brandId');
  const data = await prisma.retailOrder.findMany({ where: brandId ? { brandId } : {}, orderBy: { createdAt: 'desc' }, take: 500 });
  return NextResponse.json({ data });
}

const schema = z.object({
  partnerName: z.string().trim().min(1).max(80),
  partnerPoNo: z.string().trim().min(1, 'Give the PO number.').max(60),
  partnerPoDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the PO date.'),
  pricesExGst: z.boolean(),
  brandId: z.string().min(1, 'Pick the brand.'),
  delivery: z.enum(['BRAND', 'BACKBONE']),
  lines: z.array(lineInput).min(1, 'Add at least one line.').max(300),
  notes: z.string().trim().max(1000).nullish(),
});

const ANJU = 'c493nlazeaubf233ra73l5a5o', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8';

/** Records a partner PO for one brand and checks every price against the master. A mismatch holds it (PRICE_HOLD). */
export async function POST(req: NextRequest) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const d = p.data;
  const brand = await prisma.retailBrand.findUnique({ where: { id: d.brandId } });
  if (!brand) return bad('That brand was not found.');
  const partner = await prisma.retailPartner.findFirst({ where: { name: { equals: d.partnerName, mode: 'insensitive' }, active: true } });
  if (!partner) return bad('Pick a retail partner from the list (add new ones in Brands & products).');
  const dup = await prisma.retailOrder.findFirst({ where: { partnerId: partner.id, brandId: brand.id, partnerPoNo: d.partnerPoNo, cancelledAt: null }, select: { number: true } });
  if (dup) return bad(`This PO is already in Desk as ${dup.number}. Open it to send a corrected PO.`);
  const lines = await checkAgainstMaster(brand, d.lines, d.pricesExGst, partner.id);
  const base = {
    number: await nextOrderNumber(), partnerId: partner.id, partnerName: partner.name, partnerPoNo: d.partnerPoNo, partnerPoDate: d.partnerPoDate,
    pricesExGst: d.pricesExGst, brandId: brand.id, brandName: brand.name, delivery: d.delivery, lines: json(lines), notes: d.notes || null,
    createdById: user.id, createdByName: user.name, appointments: [], receipts: [], payouts: [], discrepancies: [], files: [],
  };
  const extra = await derived({ ...base, lines: lines as never, cancelledAt: null, brandPo: null, confirmation: null, grn: null });
  const order = await prisma.retailOrder.create({ data: { ...base, ...extra } });
  if (extra.priceIssues > 0) {
    for (const id of new Set([ANJU, WASEEM].filter((x) => x !== user.id))) {
      await createNotification(id, 'SYSTEM', `Retail PO on hold: ${order.number}`, `${partner.name} PO ${d.partnerPoNo} (${brand.name}) has ${extra.priceIssues} line(s) that do not match the master. Waiting for a corrected PO.`, `/retail?order=${order.id}`, { email: false });
    }
  }
  return NextResponse.json({ data: order }, { status: 201 });
}
