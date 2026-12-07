import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { planOf, requirePnl } from '@/lib/finance/pnl/server';
import { lineUpdate } from '@/lib/finance/pnl/schemas';

type Ctx = { params: Promise<{ id: string }> };

/** Edits a plan line: name, section, rates, Tally names, or plan figures (only the months sent change). */
export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { error } = await requirePnl();
  if (error) return error;
  const p = lineUpdate.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const row = await prisma.pnlLine.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { plan, ...rest } = p.data;
  let nextPlan: Record<string, number> | undefined;
  if (plan) {
    nextPlan = planOf(row.plan);
    for (const [m, v] of Object.entries(plan)) { if (v == null || v === 0) delete nextPlan[m]; else nextPlan[m] = v; }
  }
  const line = await prisma.pnlLine.update({ where: { id }, data: { ...rest, ...(nextPlan ? { plan: nextPlan } : {}) } });
  return NextResponse.json({ data: line });
}

export async function DELETE(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { error } = await requirePnl();
  if (error) return error;
  await prisma.pnlLine.deleteMany({ where: { id } });
  return NextResponse.json({ data: { ok: true } });
}
