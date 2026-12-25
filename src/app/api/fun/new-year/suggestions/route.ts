import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import {
  ANON, festiveState, festiveYear, suggestionKey, SUGGESTION_AREAS, SUGGESTION_MAX, SUGGESTIONS_PER_PERSON,
} from '@/lib/fun/festive';

const schema = z.object({
  area: z.number().int().min(0).max(SUGGESTION_AREAS.length - 1),
  text: z.string().trim().min(5).max(SUGGESTION_MAX),
  anonymous: z.boolean().optional(),
});

/** Tell Backbone what you want from it next year. Sent without a name, the note is stored without one. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const now = new Date();
  if (!festiveState(now)) return NextResponse.json({ error: 'This box is open from 20 December to 31 January.' }, { status: 400 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: `Write a few words, up to ${SUGGESTION_MAX} characters.` }, { status: 400 });
  const { area, text, anonymous } = parsed.data;

  const key = suggestionKey(festiveYear(now));
  if (anonymous) {
    // No name is kept, so the only guard is a ceiling on the box as a whole
    if (await prisma.funEntry.count({ where: { key, userId: ANON } }) >= 300) return NextResponse.json({ error: 'The box is full. Please send this one with your name.' }, { status: 400 });
  } else if (await prisma.funEntry.count({ where: { key, userId: user.id } }) >= SUGGESTIONS_PER_PERSON) {
    return NextResponse.json({ error: `You have sent ${SUGGESTIONS_PER_PERSON} already. Remove one to send another.` }, { status: 400 });
  }
  await prisma.funEntry.create({ data: { key, userId: anonymous ? ANON : user.id, choice: area, text } });
  return NextResponse.json({ data: { ok: true } });
}

/** Take back a note I sent with my name. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const row = id ? await prisma.funEntry.findFirst({ where: { id, userId: user.id, key: { startsWith: 'sug:' } }, select: { id: true } }) : null;
  if (!row) return NextResponse.json({ error: 'That note is not yours to remove.' }, { status: 404 });
  await prisma.funEntry.delete({ where: { id: row.id } });
  return NextResponse.json({ data: { ok: true } });
}
