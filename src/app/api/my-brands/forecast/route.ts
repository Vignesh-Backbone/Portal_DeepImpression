import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';

const Body = z.object({
  brand: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/), month: z.string().regex(/^\d{4}-\d{2}$/),
  growthPct: z.coerce.number().min(-100).max(1000).default(0), note: z.string().trim().max(500).optional().nullable(),
  events: z.array(z.object({
    name: z.string().trim().min(1, 'Name each event.').max(80), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give each event a start date.'),
    days: z.coerce.number().int().min(1).max(60), spikePct: z.coerce.number().min(-100).max(5000), platform: z.string().trim().max(60).optional().nullable(),
  })).max(30),
});

/** PUT: the KAM's forecast settings for a brand and month: general change in sales and the events with their DRR spike. */
export async function PUT(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  const p = Body.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the forecast.' }, { status: 400 });
  const { brand, month, growthPct, events, note } = p.data;
  if (!canSee(scope, brand)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  const data = { growthPct, events: events as unknown as object, note: note || null, updatedById: user.id };
  await prisma.brandForecast.upsert({ where: { brand_month: { brand, month } }, create: { brand, month, ...data }, update: data });
  return NextResponse.json({ data: { ok: true } });
}
