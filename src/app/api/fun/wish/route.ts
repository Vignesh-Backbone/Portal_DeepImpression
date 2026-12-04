import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { nextOccurrence } from '@/lib/details/celebrations';
import { createNotification } from '@/lib/notifications';

const schema = z.object({ userId: z.string().min(1), text: z.string().trim().max(140).optional() });

/** Wish a teammate a happy birthday (only on the day, once each). They get a notification. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Wishes can be up to 140 characters.' }, { status: 400 });
  const { userId, text } = parsed.data;
  if (userId === user.id) return NextResponse.json({ error: 'You cannot wish yourself — but happy birthday!' }, { status: 400 });

  const person = await prisma.user.findFirst({
    where: { id: userId, isActive: true },
    select: { id: true, details: { select: { dateOfBirth: true, hideBirthday: true } } },
  });
  const dob = person?.details?.dateOfBirth;
  if (!person || !dob || person.details?.hideBirthday) return NextResponse.json({ error: 'That birthday is not shared.' }, { status: 404 });
  const n = nextOccurrence(dob, new Date());
  if (n.daysAway !== 0) return NextResponse.json({ error: 'Wishes open on the day itself.' }, { status: 400 });

  const key = `wish:${userId}:${n.date}`;
  const already = await prisma.funEntry.findFirst({ where: { key, userId: user.id }, select: { id: true } });
  if (already) return NextResponse.json({ data: { ok: true, already: true } });
  await prisma.funEntry.create({ data: { key, userId: user.id, text: text || null } });

  const from = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
  await createNotification(userId, 'SYSTEM', `🎂 ${from?.name ?? 'A teammate'} wished you a happy birthday`, text || 'Have a wonderful day!', '/dashboard');
  return NextResponse.json({ data: { ok: true } });
}
