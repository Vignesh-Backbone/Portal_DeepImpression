import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { cleanResolutions, festiveYear, packResolutions, resolutionKey, MAX_RESOLUTIONS, RESOLUTION_MAX } from '@/lib/fun/festive';

const schema = z.object({
  items: z.array(z.object({ text: z.string().max(RESOLUTION_MAX * 2), shared: z.boolean().optional(), done: z.boolean().optional() })).max(MAX_RESOLUTIONS * 2),
});

/** Save my resolutions for the year: the whole list each time (add, edit, tick off, remove). */
export async function PUT(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: `Up to ${MAX_RESOLUTIONS} resolutions, ${RESOLUTION_MAX} characters each.` }, { status: 400 });

  const items = cleanResolutions(parsed.data.items);
  const key = resolutionKey(festiveYear(new Date()));
  const rows = await prisma.funEntry.findMany({ where: { key, userId: user.id }, orderBy: { updatedAt: 'desc' }, select: { id: true } });
  if (items.length === 0) {
    if (rows.length) await prisma.funEntry.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  } else if (rows.length) {
    await prisma.funEntry.update({ where: { id: rows[0].id }, data: { text: packResolutions(items) } });
    if (rows.length > 1) await prisma.funEntry.deleteMany({ where: { id: { in: rows.slice(1).map((r) => r.id) } } });
  } else {
    await prisma.funEntry.create({ data: { key, userId: user.id, text: packResolutions(items) } });
  }
  return NextResponse.json({ data: { items } });
}
