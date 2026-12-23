import { NextResponse, type NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { getISTDateString } from '@/lib/attendance';
import { addDaysKey, fillDays } from '@/lib/meta/metrics';
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';
import {
  FINISHED, NOT_RANKED, dailyStrip, finishedAtFrom, isFinished, ownersOf, partDoneOf, periodRange, scorePeople,
  type Period, type ScoreTask,
} from '@/lib/taskScore';

const PERIODS: Period[] = ['today', 'week', 'month', 'custom'];
const STRIP_DAYS = 14;
const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);

// ── GET - the Task Scoreboard ─────────────────────────────────────────────────
// Admins and the people in SEES_ALL_PEOPLE (Arun Das) see everyone, ranked, except NOT_RANKED (Vineeth, Anju, Prejith).
// Everyone else gets only their own row: their own numbers, never anyone else's.
// Only counts come back, never task titles, so private tasks add to the numbers without being shown.

export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const seesAll = user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id);
  const sp = req.nextUrl.searchParams;
  const period = (PERIODS as string[]).includes(sp.get('period') ?? '') ? (sp.get('period') as Period) : 'today';
  const today = getISTDateString();
  const range = periodRange(period, today, { from: sp.get('from'), to: sp.get('to') });
  const stripFrom = addDaysKey(today, -(STRIP_DAYS - 1));
  const windowFrom = range.from < stripFrom ? range.from : stripFrom;
  const windowTo = range.to > today ? range.to : today;
  const start = istStart(windowFrom);
  const end = istStart(addDaysKey(windowTo, 1));

  const mine: Prisma.TaskWhereInput = { OR: [{ assigneeId: user.id }, { participants: { some: { userId: user.id } } }] };
  const where: Prisma.TaskWhereInput = {
    deletedAt: { isSet: false },
    AND: [
      {
        OR: [
          { dueDate: { gte: start, lt: end } },                                  // due in the window
          { status: { in: [...FINISHED] }, updatedAt: { gte: start } },           // may have been finished in the window
          { status: { notIn: [...FINISHED] }, dueDate: { lt: istStart(today) } }, // open and overdue now
        ],
      },
      ...(seesAll ? [] : [mine]),
    ],
  };

  try {
    const [rows, people] = await Promise.all([
      prisma.task.findMany({
        where,
        select: {
          id: true, status: true, dueDate: true, createdAt: true, updatedAt: true, doneAt: true, closedAt: true,
          assigneeId: true, participants: { select: { userId: true, kind: true, partDone: true } },
        },
      }),
      seesAll
        ? prisma.user.findMany({ where: { isActive: true, id: { notIn: [...NOT_RANKED] } }, select: { id: true, name: true, avatarUrl: true }, orderBy: { name: 'asc' } })
        : Promise.resolve([{ id: user.id, name: user.name, avatarUrl: user.avatarUrl }]),
    ]);

    // When each finished task was finished, from its status history
    const finishedIds = rows.filter((t) => isFinished(t.status)).map((t) => t.id);
    const history = finishedIds.length
      ? await prisma.taskHistory.findMany({
          where: { taskId: { in: finishedIds }, action: 'STATUS_CHANGED' },
          select: { taskId: true, newRawValue: true, createdAt: true },
        })
      : [];
    const events = new Map<string, { at: Date; status: string }[]>();
    for (const h of history) {
      if (!h.newRawValue) continue;
      const list = events.get(h.taskId) ?? [];
      list.push({ at: h.createdAt, status: h.newRawValue });
      events.set(h.taskId, list);
    }

    const tasks: ScoreTask[] = rows.map((t) => ({
      id: t.id,
      status: t.status,
      dueDate: t.dueDate,
      createdAt: t.createdAt,
      completedAt: isFinished(t.status) ? finishedAtFrom(events.get(t.id) ?? [], t.doneAt ?? t.closedAt ?? t.updatedAt) : null,
      partDoneIds: partDoneOf(t),
      // Someone who cannot see everyone only ever gets their own row
      ownerIds: seesAll ? ownersOf(t) : ownersOf(t).filter((id) => id === user.id),
    }));

    const scores = scorePeople(tasks, people, { ...range, today });
    const days = fillDays(stripFrom, today);
    const strip = dailyStrip(tasks, scores.map((s) => s.id), days);

    return NextResponse.json({
      data: {
        scope: seesAll ? 'everyone' : 'mine',
        period, from: range.from, to: range.to, today,
        days,
        people: scores.map((s) => ({ ...s, strip: strip[s.id] })),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
