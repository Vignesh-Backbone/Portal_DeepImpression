import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { CHAT_KINDS, EMAIL_KINDS, chatChoices, emailChoices } from '@/lib/notifyPrefs';

/** My choices: which bell notifications also come by email, and how I hear about chat messages (all on until turned off). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { notifyPrefs: true } });
  return NextResponse.json({ data: { email: emailChoices(u?.notifyPrefs), chat: chatChoices(u?.notifyPrefs) } });
}

const schema = z.object({
  email: z.record(z.enum(EMAIL_KINDS.map((k) => k.key) as [string, ...string[]]), z.boolean()).optional(),
  chat:  z.record(z.enum(CHAT_KINDS.map((k) => k.key) as [string, ...string[]]), z.boolean()).optional(),
});

export async function PUT(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Unknown choice' }, { status: 400 });
  const current = await prisma.user.findUnique({ where: { id: user.id }, select: { notifyPrefs: true } });
  const email = { ...emailChoices(current?.notifyPrefs), ...parsed.data.email };
  const chat = { ...chatChoices(current?.notifyPrefs), ...parsed.data.chat };
  await prisma.user.update({ where: { id: user.id }, data: { notifyPrefs: { email, chat } } });
  return NextResponse.json({ data: { email, chat } });
}
