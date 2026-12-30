import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { bad, canEditMasters, requireRetail } from '@/lib/retail/access';
import { CHANNELS } from '@/lib/retail/math';

const schema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, 'Give the partner a name.').max(80),
  channel: z.enum(CHANNELS),
  paymentDays: z.number().int().min(0).max(180),
  active: z.boolean(),
});

/** Adds or changes a retail partner (RK World, Flipkart Minutes, ...): Vineeth, Anju or Waseem. Orders keep their partner name. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (!canEditMasters(user)) return bad('Only Vineeth, Anju, Prejith or Waseem can change the retail masters.', 403);
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const { id, ...d } = p.data;
  const clash = await prisma.retailPartner.findFirst({ where: { name: { equals: d.name, mode: 'insensitive' }, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  if (clash) return bad('There is already a partner with that name.');
  const data = { ...d, updatedByName: user.name };
  const row = id ? await prisma.retailPartner.update({ where: { id }, data }) : await prisma.retailPartner.create({ data });
  return NextResponse.json({ data: row });
}
