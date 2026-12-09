import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePnl } from '@/lib/finance/pnl/server';

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ ignored: z.boolean() });

/** Leaves a captured invoice or bill out of the P&L (read wrongly, not ours, a quotation…), or brings it back. Nothing is deleted. */
export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { error } = await requirePnl();
  if (error) return error;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Check the details.' }, { status: 400 });
  const row = await prisma.finDoc.findUnique({ where: { id }, select: { id: true } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.finDoc.update({ where: { id }, data: { ignored: p.data.ignored } });
  return NextResponse.json({ data: { ok: true } });
}
