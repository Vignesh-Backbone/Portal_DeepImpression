import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { istDayKey } from '@/lib/recurringSchedule';
import { FIRST_MONTH, STAR_JUDGES, monthBefore, monthTitle } from '@/lib/starOfMonth';
import { loadStars } from '@/lib/starOfMonthServer';

export const maxDuration = 60;

/** GET /api/cron/star-month: 10:00 India time on the 1st, 3rd and 5th. Asks top management to confirm last month's Star, until one of them has. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  const month = monthBefore(istDayKey().slice(0, 7));
  if (month < FIRST_MONTH) return NextResponse.json({ skipped: 'trial month' });
  if (await prisma.starMonth.count({ where: { id: month } })) return NextResponse.json({ skipped: 'confirmed already' });
  const top = (await loadStars(month, true).catch(() => [])).filter((s) => s.qualified).slice(0, 3);
  const text = top.length ? `Top scores: ${top.map((s) => `${s.name} ${s.points.total}`).join(', ')}. Nothing is announced until one of you confirms.` : 'Open it to review the scores. Nothing is announced until one of you confirms.';
  await Promise.all([...STAR_JUDGES].map((id) => createNotification(id, 'SYSTEM', `Confirm the Star of the Month for ${monthTitle(month)}`, text, `/star?month=${month}`, { email: true })));
  return NextResponse.json({ asked: STAR_JUDGES.size, month });
}
