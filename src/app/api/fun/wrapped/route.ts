import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { addDays, finishedAt, istDayKey, istStart, weekday } from '@/lib/fun/home';
import { hourLabel, istHour, mode, periodRange, personality, WEEKDAYS, type WrappedPeriod } from '@/lib/fun/wrapped';

/** My Wrapped for last month or this financial year: real numbers from my own work. */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const period: WrappedPeriod = req.nextUrl.searchParams.get('period') === 'year' ? 'year' : 'month';
  const range = periodRange(period, istDayKey(new Date()));
  const start = istStart(range.from);
  const end = istStart(addDays(range.to, 1));
  const notDeleted = { deletedAt: { isSet: false } };
  const inRange = { gte: start, lt: end };

  const [mine, reviewed, comments, attendance] = await Promise.all([
    prisma.task.findMany({
      where: {
        ...notDeleted,
        AND: [
          { OR: [{ doneAt: inRange }, { closedAt: inRange }] },
          { OR: [{ doneById: user.id }, { assigneeId: user.id }] },
        ],
      },
      select: { doneAt: true, closedAt: true, dueDate: true, client: { select: { name: true } } },
    }),
    prisma.task.count({ where: { ...notDeleted, closedById: user.id, closedAt: inRange, NOT: { assigneeId: user.id } } }),
    prisma.comment.count({ where: { authorId: user.id, createdAt: inRange } }),
    prisma.attendance.count({ where: { userId: user.id, date: inRange } }),
  ]);

  // Only finishes that really happened inside the period
  const finishes: { at: Date; due: Date | null; client: string | null }[] = [];
  for (const t of mine) {
    const at = finishedAt(t);
    if (at && at >= start && at < end) finishes.push({ at, due: t.dueDate, client: t.client?.name ?? null });
  }

  const withDue = finishes.filter((f) => f.due);
  const onTime = withDue.filter((f) => istDayKey(f.at) <= istDayKey(f.due!)).length;
  const onTimePct = withDue.length ? Math.round((onTime / withDue.length) * 100) : null;
  const day = mode(finishes.map((f) => weekday(istDayKey(f.at))));
  const hour = mode(finishes.map((f) => istHour(f.at)));
  const client = mode(finishes.map((f) => f.client).filter((c): c is string => !!c));
  const clients = new Set(finishes.map((f) => f.client).filter(Boolean)).size;
  const p = personality({ finished: finishes.length, onTimePct, reviewed, comments, clients });

  return NextResponse.json({
    data: {
      period, label: range.label, from: range.from, to: range.to,
      finished: finishes.length,
      onTimePct,
      busiestDay: day ? { name: WEEKDAYS[day.value], count: day.count } : null,
      powerHour: hour ? { label: hourLabel(hour.value), count: hour.count } : null,
      topClient: client ? { name: client.value, count: client.count } : null,
      clients,
      reviewed,
      comments,
      daysIn: attendance,
      personality: p,
    },
  });
}
