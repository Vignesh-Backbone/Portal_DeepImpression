import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { getISTDateString } from '@/lib/attendance';
import { addDaysKey } from '@/lib/meta/metrics';
import { FINISHED, finishedAtFrom, isFinished, ownersOf, scorePeople, weekStart, type ScoreTask } from '@/lib/taskScore';
import { dayKey } from '@/lib/taskGrid';
import { boards, teamTotals, toInr, top, type Board, type PerformerInput } from '@/lib/topPerformers';

/** Not on the wall: Vineeth (the founder). */
const NOT_RANKED = new Set(['cmx9vaffz0000qt851pq2qa1v']);
const PERIODS = ['week', 'lastWeek', 'month', 'lastMonth'] as const;
type P = typeof PERIODS[number];
const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);

function rangeOf(p: P, today: string): { from: string; to: string; weeks: number } {
  const monday = weekStart(today);
  if (p === 'week') return { from: monday, to: today, weeks: 1 };
  if (p === 'lastWeek') return { from: addDaysKey(monday, -7), to: addDaysKey(monday, -1), weeks: 1 };
  const first = `${today.slice(0, 8)}01`;
  if (p === 'month') return { from: first, to: today, weeks: Math.max(1, (Number(today.slice(8)) / 7)) };
  const lastEnd = addDaysKey(first, -1);
  return { from: `${lastEnd.slice(0, 8)}01`, to: lastEnd, weeks: Number(lastEnd.slice(8)) / 7 };
}

/**
 * GET ?period=week|lastWeek|month|lastMonth — the Top performers wall, for every employee: the top five on each board,
 * the team's totals, and the viewer's own place on each board. Numbers only: never a task's title.
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const asked = req.nextUrl.searchParams.get('period') as P;
  const period: P = PERIODS.includes(asked) ? asked : 'week';
  const today = getISTDateString();
  const { from, to, weeks } = rangeOf(period, today);
  const start = istStart(from), end = istStart(addDaysKey(to, 1));

  try {
    const [people, rows, attendance, wins] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true, id: { notIn: [...NOT_RANKED] } }, select: { id: true, name: true, avatarUrl: true } }),
      prisma.task.findMany({
        where: { deletedAt: { isSet: false }, OR: [{ dueDate: { gte: start, lt: end } }, { status: { in: [...FINISHED] }, updatedAt: { gte: start } }] },
        select: { id: true, status: true, dueDate: true, createdAt: true, updatedAt: true, doneAt: true, closedAt: true, momId: true, assigneeId: true, participants: { select: { userId: true, kind: true } } },
      }),
      prisma.attendance.findMany({ where: { date: { gte: start, lt: end } }, select: { userId: true, sessions: { select: { clockOut: true, durationMins: true } } } }),
      prisma.clientWork.findMany({ where: { status: 'APPROVED', date: { gte: from, lte: to }, kind: { in: ['MONEY_SAVED', 'EXTRA_SALES'] } }, select: { doneById: true, amount: true, currency: true } }),
    ]);

    // when each finished task was finished, from its status history (as the Task Scoreboard does)
    const finishedIds = rows.filter((t) => isFinished(t.status)).map((t) => t.id);
    const history = finishedIds.length ? await prisma.taskHistory.findMany({ where: { taskId: { in: finishedIds }, action: 'STATUS_CHANGED' }, select: { taskId: true, newRawValue: true, createdAt: true } }) : [];
    const events = new Map<string, { at: Date; status: string }[]>();
    for (const h of history) if (h.newRawValue) (events.get(h.taskId) ?? events.set(h.taskId, []).get(h.taskId)!).push({ at: h.createdAt, status: h.newRawValue });
    const tasks: (ScoreTask & { momId: string | null })[] = rows.map((t) => ({
      id: t.id, status: t.status, dueDate: t.dueDate, createdAt: t.createdAt, momId: t.momId, ownerIds: ownersOf(t),
      completedAt: isFinished(t.status) ? finishedAtFrom(events.get(t.id) ?? [], t.doneAt ?? t.closedAt ?? t.updatedAt) : null,
    }));
    const scores = new Map(scorePeople(tasks, people, { from, to, today }).map((s) => [s.id, s]));

    const minutes = new Map<string, { m: number; days: number }>();
    for (const a of attendance) {
      const m = a.sessions.reduce((n, s) => n + (s.clockOut ? s.durationMins ?? 0 : 0), 0);
      const r = minutes.get(a.userId) ?? { m: 0, days: 0 };
      r.m += m; if (a.sessions.length) r.days++;
      minutes.set(a.userId, r);
    }
    const value = new Map<string, { v: number; n: number }>();
    for (const w of wins) { const r = value.get(w.doneById) ?? { v: 0, n: 0 }; r.v += toInr(w.amount ?? 0, w.currency); r.n++; value.set(w.doneById, r); }
    const mom = new Map<string, number>();
    for (const t of tasks) {
      if (!t.momId || !t.completedAt) continue;
      const k = dayKey(t.completedAt);
      if (k < from || k > to) continue;
      for (const id of t.ownerIds) mom.set(id, (mom.get(id) ?? 0) + 1);
    }

    const input: PerformerInput[] = people.map((p) => {
      const s = scores.get(p.id);
      return {
        id: p.id, name: p.name ?? '', avatarUrl: p.avatarUrl,
        due: s?.due ?? 0, dueDone: s?.dueDone ?? 0, completed: s?.completed ?? 0, onTime: s?.onTime ?? 0, late: s?.late ?? 0,
        minutes: minutes.get(p.id)?.m ?? 0, daysLogged: minutes.get(p.id)?.days ?? 0,
        valueInr: value.get(p.id)?.v ?? 0, wins: value.get(p.id)?.n ?? 0, momDone: mom.get(p.id) ?? 0,
      };
    });
    const all = boards(input, weeks);
    const me = Object.fromEntries((Object.keys(all) as Board[]).map((b) => {
      const e = all[b].find((x) => x.id === user.id);
      return [b, e ? { rank: e.rank, of: all[b].length, value: e.value, detail: e.detail } : null];
    }));
    return NextResponse.json({
      data: {
        period, from, to, team: teamTotals(input),
        boards: Object.fromEntries((Object.keys(all) as Board[]).map((b) => [b, top(all[b])])),
        me, ranked: !NOT_RANKED.has(user.id),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
