import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePnl } from '@/lib/finance/pnl/server';
import { lineCreate } from '@/lib/finance/pnl/schemas';

/** Adds a plan line (a new client or a new cost) to a year. */
export async function POST(req: Request) {
  const { error } = await requirePnl();
  if (error) return error;
  const p = lineCreate.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const last = await prisma.pnlLine.findFirst({ where: { fy: p.data.fy }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const line = await prisma.pnlLine.create({ data: { ...p.data, plan: p.data.plan ?? {}, aliases: [], sortOrder: (last?.sortOrder ?? 0) + 1 } });
  return NextResponse.json({ data: line });
}
