import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { cleanLink } from '@/lib/spotlight';
import { markTarget } from '@/lib/saleEventsServer';
import { packMark, saleMarkKey, unpackMark } from '@/lib/saleEvents';

const schema = z.object({
  clientId: z.string().min(1).max(40),
  kind: z.enum(['plan', 'deals', 'skip']),
  on: z.boolean(),
  link: z.string().max(300).nullish(),
});

/**
 * A brand's KAM (or a lead) marks the brand for a sale: event plan submitted, deals and deal prices closed, or not
 * taking part. `on: false` takes the mark back.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'A preview cannot change anything.' }, { status: 403 });
  const { id } = await ctx.params;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'That did not look right. Please try again.' }, { status: 400 });
  const { clientId, kind, on } = parsed.data;
  const target = await markTarget(user, id, clientId, new Date());
  if (!target) return NextResponse.json({ error: 'You can only update your own brands, and only while the sale is open.' }, { status: 403 });
  const link = (parsed.data.link ?? '').trim();
  if (kind === 'plan' && on && link && !cleanLink(link)) return NextResponse.json({ error: 'The plan link must be an https address.' }, { status: 400 });

  const key = saleMarkKey(id);
  const mine = (await prisma.funEntry.findMany({ where: { key }, take: 5000, select: { id: true, text: true } }))
    .filter((r) => { const m = unpackMark(r.text); return m?.clientId === clientId && m.kind === kind; }).map((r) => r.id);
  if (mine.length) await prisma.funEntry.deleteMany({ where: { id: { in: mine } } });
  if (on) await prisma.funEntry.create({ data: { key, userId: user.id, text: packMark(clientId, kind, kind === 'plan' ? link : undefined) } });
  return NextResponse.json({ data: { ok: true } });
}
