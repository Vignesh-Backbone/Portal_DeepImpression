import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { istDayKey, mondayOf } from '@/lib/fun/home';

const schema = z.object({ choice: z.union([z.literal(0), z.literal(1)]) });

/** Vote in this week's this-or-that. Voting again changes your answer. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Pick one of the two answers.' }, { status: 400 });

  const key = `tot:${mondayOf(istDayKey(new Date()))}`;
  const existing = await prisma.funEntry.findFirst({ where: { key, userId: user.id }, select: { id: true } });
  if (existing) await prisma.funEntry.update({ where: { id: existing.id }, data: { choice: parsed.data.choice } });
  else await prisma.funEntry.create({ data: { key, userId: user.id, choice: parsed.data.choice } });
  return NextResponse.json({ data: { ok: true } });
}
