import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { requireBooks } from '@/lib/finance/books/server';
import { TYPED_COMPONENTS } from '@/lib/finance/books/keys';

const body = z.object({
  component: z.string().refine((c) => TYPED_COMPONENTS.includes(c), 'This payable comes from the salary register and cannot be typed in.'),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  amount: z.number().min(0).max(1e10).nullable(),
});

/** The payable for one month as per the filed return (GST, vendor TDS). Sending no amount takes the figure away. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireBooks();
  if (error) return error;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the amount.' }, { status: 400 });
  const { component, month, amount } = parsed.data;
  const where = { component_month: { component, month } };
  const before = await prisma.finDue.findUnique({ where });
  if (amount == null) { if (before) await prisma.finDue.delete({ where }); }
  else await prisma.finDue.upsert({ where, update: { amount, byName: user.name }, create: { component, month, amount, byName: user.name } });
  await createAuditLog(user.id, 'FINANCE_DUE_SET', `${component}:${month}`, 'FinDue', { [`${component} ${month}`]: { before: before?.amount ?? null, after: amount } });
  return NextResponse.json({ data: { ok: true } });
}
