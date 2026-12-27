import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { istDayKey } from '@/lib/recurringSchedule';
import { STAR_JUDGES, competes } from '@/lib/starOfMonth';
import { forgetStars } from '@/lib/starOfMonthServer';

const Body = z.union([
  z.object({ remove: z.string().min(1) }),
  z.object({ personId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), title: z.string().trim().min(5, 'Say what the win was.').max(200) }),
]);

/** POST: top management adds a win for Backbone (a new client, extra business), or takes one back. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!STAR_JUDGES.has(user.id)) return NextResponse.json({ error: 'Only top management can add these.' }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pick the person and the day, and say what the win was.' }, { status: 400 });
  const d = parsed.data, date = 'remove' in d ? (await prisma.backboneWin.findUnique({ where: { id: d.remove }, select: { date: true } }))?.date : d.date;
  if (!date) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (await prisma.starMonth.count({ where: { id: date.slice(0, 7) } })) return NextResponse.json({ error: 'That month already has its Star, so its wins are closed.' }, { status: 409 });
  if ('remove' in d) await prisma.backboneWin.update({ where: { id: d.remove }, data: { removed: true } });
  else {
    if (d.date > istDayKey()) return NextResponse.json({ error: 'The day cannot be in the future.' }, { status: 400 });
    const p = await prisma.user.findFirst({ where: { id: d.personId, isActive: true }, select: { id: true, name: true, department: true } });
    if (!p || !competes(p)) return NextResponse.json({ error: 'Pick someone who competes for the Star.' }, { status: 400 });
    await prisma.backboneWin.create({ data: { personId: p.id, personName: p.name ?? '', date: d.date, title: d.title, createdById: user.id, createdByName: user.name } });
  }
  forgetStars();
  return NextResponse.json({ data: { ok: true } });
}
