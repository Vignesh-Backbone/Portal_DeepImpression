import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { applyAction } from '@/lib/retail/actions';
import { RetailError } from '@/lib/retail/access';

const schema = z.object({
  lines: z.array(z.object({ sku: z.string(), qty: z.number().int().min(0) })).max(300),
  deliverBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  note: z.string().trim().max(500).nullish(),
});

/** The brand confirms the stock and the date it can be ready, from its own login. Only for its own orders. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const v = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (!v.viewer) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  if (v.viewer.preview) return NextResponse.json({ error: 'This is a preview. The brand confirms from its own login.' }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Check the quantities.' }, { status: 400 });
  const { id } = await props.params;
  const order = await prisma.retailOrder.findUnique({ where: { id } });
  const brand = order && (await prisma.retailBrand.findUnique({ where: { id: order.brandId }, select: { clientId: true } }));
  if (!order || brand?.clientId !== v.viewer.client.id) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (order.stage !== 'BRAND_CONFIRM') return NextResponse.json({ error: 'This order is not waiting for your confirmation.' }, { status: 400 });
  try {
    await applyAction(order, { action: 'confirm', ...p.data }, { id: null, name: v.viewer.name || v.viewer.client.name, client: true });
    return NextResponse.json({ data: { ok: true } });
  } catch (e) {
    if (e instanceof RetailError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
