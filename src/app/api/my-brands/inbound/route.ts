import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';

const Add = z.object({
  brand: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/), platform: z.string().trim().min(1).max(60), sku: z.string().trim().min(1).max(80),
  product: z.string().trim().max(200).optional().nullable(), qty: z.coerce.number().int().min(1, 'Enter the units on the way.').max(10_000_000),
  kind: z.enum(['IN_TRANSIT', 'APPOINTMENT', 'OPEN_PO']), ref: z.string().trim().max(80).optional().nullable(),
  expected: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
});
const Close = z.object({ id: z.string().min(1), status: z.enum(['RECEIVED', 'CANCELLED']) });

/** POST: stock on the way to a platform for one product (in transit, appointment booked, open PO). Counted in inventory health. */
export async function POST(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  const p = Add.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the entry.' }, { status: 400 });
  if (!canSee(scope, p.data.brand)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  const row = await prisma.stockInbound.create({ data: { ...p.data, product: p.data.product || null, ref: p.data.ref || null, expected: p.data.expected || null, createdById: user.id } });
  return NextResponse.json({ data: { id: row.id } }, { status: 201 });
}

/** PATCH: the stock arrived (it now shows in the platform's stock figure) or the shipment/PO was cancelled. */
export async function PATCH(req: NextRequest) {
  const { scope, error } = await requireCommandCentre();
  if (error) return error;
  const p = Close.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: 'Check the entry.' }, { status: 400 });
  const row = await prisma.stockInbound.findUnique({ where: { id: p.data.id } });
  if (!row || !canSee(scope, row.brand)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.stockInbound.update({ where: { id: row.id }, data: { status: p.data.status, closedAt: new Date() } });
  return NextResponse.json({ data: { ok: true } });
}
