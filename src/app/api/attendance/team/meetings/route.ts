import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { addDays, istDayKey, istStart } from '@/lib/fun/home';
import { CalendarError, calendarClient, listMeetings } from '@/lib/google/calendar';
import { forTeam, parseDay, type TeamMeetingsDay, type TeamMemberMeetings } from '@/lib/google/teamMeetings';

/**
 * Everyone's meetings for one India day, from the Google Calendar each person linked (admin only).
 * A person who has not linked a calendar is listed as not connected. Private events come back only as "Busy".
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const today = istDayKey(new Date());
  const date = parseDay(req.nextUrl.searchParams.get('date'), today);
  const from = istStart(date);
  const to = istStart(addDays(date, 1));
  const ready = !!calendarClient();

  const people = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, designation: true, avatarUrl: true, calendarLink: true },
    orderBy: { name: 'asc' },
  });

  const members = await Promise.all(people.map(async (p): Promise<TeamMemberMeetings> => {
    const base = { userId: p.id, name: p.name, designation: p.designation, avatarUrl: p.avatarUrl };
    const linked = ready && !!(p.calendarLink as { refreshToken?: string } | null)?.refreshToken;
    if (!linked) return { ...base, connected: false, meetings: [] };
    try {
      return { ...base, connected: true, meetings: (await listMeetings(p.id, from, to, 50)).map(forTeam) };
    } catch (e) {
      // Access withdrawn means the link is gone: show them as not connected. Anything else is a passing error.
      if (e instanceof CalendarError && (e.code === 'revoked' || e.code === 'not_connected')) return { ...base, connected: false, meetings: [] };
      return { ...base, connected: true, meetings: [], error: e instanceof CalendarError ? e.message : 'Could not reach Google Calendar.' };
    }
  }));

  const data: TeamMeetingsDay = { date, today, members };
  return NextResponse.json({ data });
}
