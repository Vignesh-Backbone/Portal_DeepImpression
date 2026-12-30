import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { bad, canEditMasters, requireRetail } from '@/lib/retail/access';

const pct = z.number().min(0).max(0.95);
const schema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, 'Give the brand a name.').max(80),
  legalName: z.string().trim().max(160).nullish(),
  gstin: z.string().trim().toUpperCase().regex(/^$|^[0-9A-Z]{15}$/, 'A GSTIN has 15 letters and digits.').nullish(),
  address: z.string().trim().max(400).nullish(),
  email: z.string().trim().max(200).nullish(),
  clientId: z.string().nullish(),
  rkMargin: pct, commissionPct: pct, commissionBase: z.enum(['EX', 'INCL']),
  ixdPerUnit: z.number().min(0).max(1000), ixdUpfront: z.boolean(), defaultGst: z.number().min(0).max(0.4),
  payoutDays: z.number().int().min(0).max(90), active: z.boolean(),
  partnerMargins: z.record(z.string(), pct).optional(), // per partner; a partner left out uses rkMargin
});

/** Adds or changes a brand and its margins (Vineeth, Anju or Waseem). Orders already made keep their prices. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (!canEditMasters(user)) return bad('Only Vineeth, Anju, Prejith or Waseem can change the retail masters.', 403);
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const { id, ...d } = p.data;
  const data = { ...d, partnerMargins: d.partnerMargins ?? undefined, legalName: d.legalName || null, gstin: d.gstin || null, address: d.address || null, email: d.email || null, clientId: d.clientId || null, updatedByName: user.name };
  const clash = await prisma.retailBrand.findFirst({ where: { name: { equals: d.name, mode: 'insensitive' }, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  if (clash) return bad('There is already a brand with that name.');
  const row = id ? await prisma.retailBrand.update({ where: { id }, data }) : await prisma.retailBrand.create({ data });
  return NextResponse.json({ data: row });
}
