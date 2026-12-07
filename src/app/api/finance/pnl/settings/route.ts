import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePnl } from '@/lib/finance/pnl/server';

/** { tallyFrom: "2026-12" }: from this month on, actuals come from Tally; earlier months use the workbook's actuals. null = Tally for every month. */
const body = z.object({ tallyFrom: z.string().regex(/^\d{4}-\d{2}$/).nullable() });

export async function PATCH(req: Request) {
  const { error } = await requirePnl();
  if (error) return error;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Choose a month.' }, { status: 400 });
  await prisma.companySettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', pnlTallyFrom: p.data.tallyFrom }, update: { pnlTallyFrom: p.data.tallyFrom } });
  return NextResponse.json({ data: { ok: true } });
}
