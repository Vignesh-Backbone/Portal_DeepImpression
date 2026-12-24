import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { requireBooks } from '@/lib/finance/books/server';

const body = z.object({
  match: z.string().trim().min(3, 'Give at least 3 letters to look for.').max(80),
  category: z.string().trim().min(2).max(40),
});

/** "Every bank line whose narration contains this text is this category." Saving the same text again changes its category. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireBooks();
  if (error) return error;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Choose a category.' }, { status: 400 });
  const match = parsed.data.match.replace(/\s+/g, ' ').toUpperCase();
  const before = await prisma.bankRule.findUnique({ where: { match } });
  const rule = await prisma.bankRule.upsert({ where: { match }, update: { category: parsed.data.category, byName: user.name }, create: { match, category: parsed.data.category, byName: user.name } });
  await createAuditLog(user.id, 'FINANCE_BANK_RULE_SET', rule.id, 'BankRule', { [match]: { before: before?.category ?? null, after: rule.category } });
  return NextResponse.json({ data: { id: rule.id } });
}

/** Removes a rule (?id=): those lines go back to the Desk's own reading. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireBooks();
  if (error) return error;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const rule = await prisma.bankRule.findUnique({ where: { id } });
  if (!rule) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.bankRule.delete({ where: { id } });
  await createAuditLog(user.id, 'FINANCE_BANK_RULE_REMOVED', id, 'BankRule', { [rule.match]: { before: rule.category, after: null } });
  return NextResponse.json({ data: { ok: true } });
}
