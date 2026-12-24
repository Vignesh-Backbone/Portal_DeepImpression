import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { isHomeDay } from '@/lib/wfh';
import { getISTMidnight, getISTDateString } from '@/lib/attendance';
import { MAX_SESSIONS_PER_DAY, readAwaySince, step } from '@/lib/autoAttendance';
import { differenceInMinutes } from 'date-fns';

/**
 * POST /api/attendance/heartbeat: "still here" from an open Desk on a laptop, about once a minute.
 * Body: { awaySince?: ISO time } when the computer reports nobody at it or its screen locked.
 * Opens, keeps and ends the person's sessions as lib/autoAttendance.ts describes. Answers
 * { tracking: false } for people who need no clock-in, so their Desk stops sending.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ tracking: false });

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { attendanceMode: true, isActive: true } });
  if (!me?.isActive || me.attendanceMode === 'ANYWHERE') return NextResponse.json({ tracking: false });

  const now = new Date();
  const body = (await req.json().catch(() => ({}))) as { awaySince?: unknown };
  const awaySince = readAwaySince(body?.awaySince, now);
  const todayIST = getISTMidnight(now);

  try {
    let attendance = await prisma.attendance.findUnique({
      where: { userId_date: { userId: user.id, date: todayIST } },
      include: { sessions: { orderBy: { clockIn: 'asc' } } },
    });
    const open = attendance?.sessions.find((s) => !s.clockOut) ?? null;
    const next = step(open ? { clockIn: open.clockIn, lastSeenAt: open.lastSeenAt ?? null } : null, now, {
      awaySince,
      paused: !!attendance?.autoPaused,
      full: (attendance?.sessions.length ?? 0) >= MAX_SESSIONS_PER_DAY,
    });

    if (open && next.close) {
      await prisma.attendanceSession.update({
        where: { id: open.id },
        data: {
          clockOut: next.close,
          durationMins: Math.max(0, differenceInMinutes(next.close, open.clockIn)),
          note: awaySince && !next.start ? 'Ended when nobody was at the laptop' : 'Ended when the laptop went to sleep or Desk was closed',
        },
      });
    } else if (open && next.touch) {
      await prisma.attendanceSession.update({ where: { id: open.id }, data: { lastSeenAt: now } });
    }

    if (next.start) {
      if (!attendance) {
        const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? null;
        // Saturday, or an approved work from home day, is recorded as WFH, as a manual clock-in does
        const dayStart = new Date(`${getISTDateString(now)}T00:00:00Z`);
        const wfh = await prisma.wfhRequest.findFirst({ where: { userId: user.id, status: 'APPROVED', fromDate: { lte: dayStart }, toDate: { gte: dayStart } }, select: { id: true } });
        attendance = await prisma.attendance.upsert({
          where: { userId_date: { userId: user.id, date: todayIST } },
          update: {},
          create: { userId: user.id, date: todayIST, type: wfh || isHomeDay(getISTDateString(now)) ? 'WFH' : 'OFFICE', ipAddress: ip },
          include: { sessions: { orderBy: { clockIn: 'asc' } } },
        });
      }
      // Two Desk tabs can signal at once: open a session only if none opened meanwhile
      const stillOpen = await prisma.attendanceSession.findFirst({
        where: { attendanceId: attendance.id, OR: [{ clockOut: null }, { clockOut: { isSet: false } }] },
        select: { id: true },
      });
      if (!stillOpen) {
        await prisma.attendanceSession.create({ data: { attendanceId: attendance.id, clockIn: now, lastSeenAt: now, auto: true } });
      }
    }

    return NextResponse.json({ tracking: true, working: next.start || !!next.touch, paused: !!attendance?.autoPaused });
  } catch (e) {
    console.error('attendance heartbeat failed', e);
    return NextResponse.json({ error: 'Could not record activity.' }, { status: 500 });
  }
}
