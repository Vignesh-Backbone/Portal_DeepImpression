import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { daysBetween, istDayKey, istStart, weekday } from '@/lib/fun/home';

const KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Who's away (approved leave) on each day between `from` and `to` (yyyy-MM-dd, max ~2 months),
 * for everyone in the company. Only names and dates are shared — never the leave type or reason.
 */
export async function GET(req: NextRequest) {
  const { error } = await requireAuth();
  if (error) return error;
  const from = req.nextUrl.searchParams.get('from') ?? '';
  const to = req.nextUrl.searchParams.get('to') ?? '';
  if (!KEY.test(from) || !KEY.test(to) || to < from) return NextResponse.json({ error: 'Pass from and to as yyyy-MM-dd.' }, { status: 400 });
  if (daysBetween(from, to, 70).length >= 70) return NextResponse.json({ error: 'Ask for two months at most.' }, { status: 400 });

  const leaves = await prisma.leave.findMany({
    // Overlaps the range: starts before the day after `to`, ends on or after `from`
    where: { status: 'APPROVED', fromDate: { lt: new Date(istStart(to).getTime() + 86_400_000) }, toDate: { gte: istStart(from) } },
    select: { fromDate: true, toDate: true, days: true, user: { select: { id: true, name: true, avatarUrl: true, isActive: true } } },
  });

  const days: Record<string, { userId: string; name: string; avatarUrl: string | null; half: boolean }[]> = {};
  for (const l of leaves) {
    if (!l.user?.isActive) continue;
    const start = istDayKey(l.fromDate), end = istDayKey(l.toDate);
    const half = l.days === 0.5 && start === end;
    for (const d of daysBetween(start < from ? from : start, end > to ? to : end)) {
      if (weekday(d) === 0) continue; // Sundays are off anyway
      (days[d] ??= []).push({ userId: l.user.id, name: l.user.name, avatarUrl: l.user.avatarUrl, half });
    }
  }
  for (const list of Object.values(days)) list.sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ data: { days } });
}
