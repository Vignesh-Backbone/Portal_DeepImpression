import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import { calculateCompletedMinutes, getFirstClockIn, getISTDateString, getLastClockOut, isCurrentlyActive } from '@/lib/attendance';
import { computeDayStatus, dateKeyOf, type DayStatus } from '@/lib/timeline';
import { addDaysKey } from '@/lib/meta/metrics';
import { closeStaleSessions } from '@/lib/autoAttendance';

export interface WeekDay { dateKey: string; status: DayStatus | null; firstIn: string | null; lastOut: string | null }

/** GET: the signed-in person's own Monday to Saturday, with the same day rules as the Team Timeline. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  // A laptop that slept or closed Desk stops counting at its last signal
  await closeStaleSessions(prisma, user.id).catch((e) => console.error('closeStaleSessions failed', e));
  const todayKey = getISTDateString();
  const dow = new Date(`${todayKey}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const monday = addDaysKey(todayKey, -((dow + 6) % 7));
  const keys = Array.from({ length: 6 }, (_, i) => addDaysKey(monday, i));
  const from = new Date(`${keys[0]}T00:00:00.000Z`), to = new Date(`${keys[5]}T23:59:59.999Z`);

  try {
    const span = { userId: user.id, status: { in: ['APPROVED' as const, 'PENDING' as const] }, fromDate: { lte: to }, toDate: { gte: from } };
    const [me, attendance, leaves, wfh, holidays] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { attendanceMode: true, joiningDate: true } }),
      prisma.attendance.findMany({ where: { userId: user.id, date: { gte: from, lte: to } }, include: { sessions: { orderBy: { clockIn: 'asc' } } } }),
      prisma.leave.findMany({ where: span, select: { status: true, fromDate: true, toDate: true } }),
      prisma.wfhRequest.findMany({ where: span, select: { status: true, fromDate: true, toDate: true } }),
      getHolidayKeySet(from, to),
    ]);
    const on = (rows: { status: string; fromDate: Date; toDate: Date }[], k: string) => {
      const hit = rows.filter((r) => dateKeyOf(r.fromDate) <= k && dateKeyOf(r.toDate) >= k).map((r) => r.status);
      return hit.includes('APPROVED') ? 'APPROVED' as const : hit.length ? 'PENDING' as const : null;
    };
    const joined = me?.joiningDate ? dateKeyOf(me.joiningDate) : null;
    const data: WeekDay[] = keys.map((k) => {
      if (joined && k < joined) return { dateKey: k, status: null, firstIn: null, lastOut: null };
      const att = attendance.find((a) => dateKeyOf(a.date) === k);
      const sessions = att?.sessions ?? [];
      const isActive = k === todayKey && isCurrentlyActive(sessions);
      return {
        dateKey: k,
        status: computeDayStatus({
          dateKey: k, todayKey, isSunday: false, workedMins: calculateCompletedMinutes(sessions), sessionCount: sessions.length, isActive,
          attendanceType: (att?.type ?? null) as 'OFFICE' | 'WFH' | 'HALF_DAY' | null, leaveStatus: on(leaves, k), wfhStatus: on(wfh, k),
          anywhere: me?.attendanceMode === 'ANYWHERE', holiday: holidays.has(k),
        }),
        firstIn: getFirstClockIn(sessions)?.toISOString() ?? null,
        lastOut: isActive ? null : getLastClockOut(sessions)?.toISOString() ?? null,
      };
    });
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
