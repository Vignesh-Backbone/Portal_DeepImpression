import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { EMAIL_KINDS, emailChoices } from '@/lib/notifyPrefs';

/** My choices: which bell notifications also come by email (all on until turned off). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { notifyPrefs: true } });
  return NextResponse.json({ data: { email: emailChoices(u?.notifyPrefs) } });
}

const schema = z.object({
  email: z.record(z.enum(EMAIL_KINDS.map((k) => k.key) as [string, ...string[]]), z.boolean()).optional(),
});

export async function PUT(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Unknown choice' }, { status: 400 });
  const current = await prisma.user.findUnique({ where: { id: user.id }, select: { notifyPrefs: true } });
  const email = { ...emailChoices(current?.notifyPrefs), ...parsed.data.email };
  await prisma.user.update({ where: { id: user.id }, data: { notifyPrefs: { email } } });
  return NextResponse.json({ data: { email } });
}
