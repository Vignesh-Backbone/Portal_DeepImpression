import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clockInSchema } from '@/lib/validations/attendance';
import { requireAuth } from '@/lib/requireAuth';
import { isHomeDay } from '@/lib/wfh';
import { getISTMidnight, getISTDateString } from '@/lib/attendance';
import { MAX_SESSIONS_PER_DAY } from '@/lib/autoAttendance';

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const body   = await req.json().catch(() => ({})) as unknown;
  const parsed = clockInSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const now     = new Date();
  // Use IST midnight as the date boundary — correct for Indian employees
  const todayIST = getISTMidnight(now);

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    req.headers.get('x-real-ip') ??
    null;

  try {
    // Saturday, or an approved work from home day: the day is recorded as WFH (shown as W in the Team Timeline)
    const dayStart = new Date(`${getISTDateString(now)}T00:00:00Z`);
    const wfhToday = await prisma.wfhRequest.findFirst({ where: { userId: user.id, status: 'APPROVED', fromDate: { lte: dayStart }, toDate: { gte: dayStart } }, select: { id: true } });

    const attendance = await prisma.attendance.upsert({
      where:  { userId_date: { userId: user.id, date: todayIST } },
      update: {},
      create: { userId: user.id, date: todayIST, type: wfhToday || isHomeDay(getISTDateString(now)) ? 'WFH' : 'OFFICE', ipAddress: ip },
      include: { sessions: { orderBy: { clockIn: 'asc' } } },
    });

    const openSession = attendance.sessions.find((s) => !s.clockOut);
    if (openSession) {
      return NextResponse.json({ error: 'You are already clocked in.' }, { status: 400 });
    }

    if (attendance.sessions.length >= MAX_SESSIONS_PER_DAY) {
      return NextResponse.json(
        { error: 'Maximum clock-in limit reached for today. Contact HR if this is an error.' },
        { status: 400 },
      );
    }

    const session  = await prisma.attendanceSession.create({
      data: { attendanceId: attendance.id, clockIn: now },
    });
    // A manual Clock in turns laptop activity tracking back on after a manual Clock out
    if (attendance.autoPaused) await prisma.attendance.update({ where: { id: attendance.id }, data: { autoPaused: false } });
    const isReturn = attendance.sessions.length > 0;

    return NextResponse.json({
      data:      session,
      clockInAt: now.toISOString(),
      isReturn,
    }, { status: 201 });
  } catch (e) {
    console.error('clock-in failed', e);
    return NextResponse.json({ error: 'Could not clock you in just now. Please try again.' }, { status: 500 });
  }
}
