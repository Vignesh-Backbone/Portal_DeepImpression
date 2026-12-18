import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireRetail, RetailError } from '@/lib/retail/access';
import { actionSchema } from '@/lib/retail/schemas';
import { applyAction } from '@/lib/retail/actions';
import { LedgerError } from '@/lib/finance/ledger';
import { failure } from '@/lib/finance/guard';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { error } = await requireRetail();
  if (error) return error;
  const { id } = await props.params;
  const data = await prisma.retailOrder.findUnique({ where: { id } });
  return data ? NextResponse.json({ data }) : bad('Not found', 404);
}

/** One step of the flow: { action, ...details }. See src/lib/retail/schemas.ts. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const { id } = await props.params;
  const p = actionSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const order = await prisma.retailOrder.findUnique({ where: { id } });
  if (!order) return bad('Not found', 404);
  try {
    return NextResponse.json({ data: await applyAction(order, p.data, { id: user.id, name: user.name }) });
  } catch (e) {
    if (e instanceof RetailError) return bad(e.message);
    if (e instanceof LedgerError) return bad(e.message);
    return failure(e);
  }
}
