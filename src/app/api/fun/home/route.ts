import { startOfTodayIST } from '@/lib/taskFinish';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { nextOccurrence } from '@/lib/details/celebrations';
import {
  addDays, computeStreak, daysBetween, finishedAt, istDayKey, istStart, mondayOf,
  pixelLevel, PIXEL_STAGES, questionForWeek, SLEEPY_AT, weeklyGoal, weekStrip,
} from '@/lib/fun/home';

const STREAK_LOOKBACK = 120;
const COUNTDOWN_DAYS = 7;

/** Everything the Home fun widgets need, in one request: Pixel, my streak, birthdays, this-or-that. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const now = new Date();
  const today = istDayKey(now);
  const monday = mondayOf(today);
  const weekStart = istStart(monday);
  const fourWeeksBefore = istStart(addDays(monday, -28));
  const streakSince = istStart(addDays(today, -STREAK_LOOKBACK));
  const notDeleted = { deletedAt: { isSet: false } };

  const [teamFinished, overdue, mine, leaves, holidays, people, votes] = await Promise.all([
    prisma.task.findMany({
      where: { ...notDeleted, OR: [{ doneAt: { gte: fourWeeksBefore } }, { closedAt: { gte: fourWeeksBefore } }] },
      select: { doneAt: true, closedAt: true },
    }),
    prisma.task.count({ where: { ...notDeleted, status: { notIn: ['DONE', 'CLOSED'] }, dueDate: { lt: startOfTodayIST(now) } } }),
    prisma.task.findMany({
      where: {
        ...notDeleted,
        AND: [
          { OR: [{ doneAt: { gte: streakSince } }, { closedAt: { gte: streakSince } }] },
          { OR: [{ doneById: user.id }, { assigneeId: user.id }, { closedById: user.id }] },
        ],
      },
      select: { doneAt: true, closedAt: true },
    }),
    prisma.leave.findMany({ where: { userId: user.id, status: 'APPROVED', toDate: { gte: streakSince } }, select: { fromDate: true, toDate: true } }),
    prisma.holiday.findMany({ where: { date: { gte: streakSince } }, select: { date: true } }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, avatarUrl: true, details: { select: { dateOfBirth: true, hideBirthday: true, preferredName: true } } },
    }),
    prisma.funEntry.findMany({ where: { key: `tot:${monday}` }, select: { userId: true, choice: true } }),
  ]);

  // ── Pixel: team tasks finished this week vs a goal from recent weeks ──────────
  const weekly = [0, 0, 0, 0, 0]; // [this week, 1 week ago, … 4 weeks ago]
  for (const t of teamFinished) {
    const at = finishedAt(t);
    if (!at) continue;
    const idx = Math.floor((weekStart.getTime() - at.getTime()) / (7 * 86_400_000)) + 1;
    if (at >= weekStart) weekly[0]++;
    else if (idx >= 1 && idx <= 4) weekly[idx]++;
  }
  const goal = weeklyGoal(weekly.slice(1));
  const level = pixelLevel(weekly[0], goal);

  // ── My streak (private) ─────────────────────────────────────────────────────
  const done = new Set<string>();
  for (const t of mine) { const at = finishedAt(t); if (at) done.add(istDayKey(at)); }
  const off = new Set<string>();
  for (const l of leaves) for (const d of daysBetween(istDayKey(l.fromDate), istDayKey(l.toDate))) off.add(d);
  for (const h of holidays) off.add(istDayKey(h.date));

  // ── Birthdays: today's (for the photo spotlight) and the next one (countdown) ─
  type Bday = { userId: string; name: string; avatarUrl: string | null; date: string; daysAway: number };
  const birthdays: Bday[] = [];
  for (const u of people) {
    const dob = u.details?.dateOfBirth;
    if (!dob || u.details?.hideBirthday) continue;
    const n = nextOccurrence(dob, now);
    if (n.daysAway <= COUNTDOWN_DAYS) birthdays.push({ userId: u.id, name: u.details?.preferredName?.trim() || u.name, avatarUrl: u.avatarUrl, date: n.date, daysAway: n.daysAway });
  }
  birthdays.sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name));
  const todays = birthdays.filter((b) => b.daysAway === 0);
  // The birthday person never sees their own countdown, so it stays a surprise
  const next = birthdays.find((b) => b.daysAway > 0 && b.userId !== user.id) ?? null;

  const wishKeys = todays.map((b) => `wish:${b.userId}:${b.date}`);
  const wishes = wishKeys.length
    ? await prisma.funEntry.findMany({ where: { key: { in: wishKeys } }, select: { key: true, userId: true, text: true, createdAt: true }, orderBy: { createdAt: 'asc' } })
    : [];
  const names = new Map(people.map((p) => [p.id, p.details?.preferredName?.trim() || p.name]));
  const spotlight = todays.map((b) => {
    const mineList = wishes.filter((w) => w.key === `wish:${b.userId}:${b.date}`);
    const isMe = b.userId === user.id;
    return {
      ...b,
      isMe,
      wishCount: mineList.length,
      iWished: mineList.some((w) => w.userId === user.id),
      // Only the birthday person sees who wished them and what they said
      wishes: isMe ? mineList.map((w) => ({ from: names.get(w.userId) ?? 'A teammate', text: w.text })) : [],
    };
  });

  // ── This or that ────────────────────────────────────────────────────────────
  const q = questionForWeek(monday);
  const counts = [0, 0];
  let myChoice: number | null = null;
  for (const v of votes) {
    if (v.choice === 0 || v.choice === 1) counts[v.choice]++;
    if (v.userId === user.id) myChoice = v.choice ?? null;
  }

  return NextResponse.json({
    data: {
      today,
      pixel: { closed: weekly[0], goal, level, stage: PIXEL_STAGES[level - 1], overdue, sleepy: overdue >= SLEEPY_AT },
      streak: { days: computeStreak(done, off, today), doneToday: done.has(today), week: weekStrip(done, off, today) },
      birthdays: { today: spotlight, next },
      thisOrThat: { week: monday, a: q.a, b: q.b, counts, myChoice },
    },
  });
}
