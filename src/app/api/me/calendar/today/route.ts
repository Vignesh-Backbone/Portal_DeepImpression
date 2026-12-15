import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { addDays, istDayKey, istStart } from '@/lib/fun/home';
import { CalendarError, calendarClient, listMeetings, loadCalendarLink } from '@/lib/google/calendar';

/** Today's meetings from my Google Calendar (from an hour ago to the end of the day, India time). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const ready = !!calendarClient();
  const link = ready ? await loadCalendarLink(user.id) : null;
  if (!link) return NextResponse.json({ data: { ready, connected: false, canCreate: false, email: null, meetings: [] } });

  const now = new Date();
  const from = new Date(now.getTime() - 60 * 60_000);
  const to = istStart(addDays(istDayKey(now), 1));
  try {
    const meetings = await listMeetings(user.id, from, to);
    return NextResponse.json({ data: { ready, connected: true, canCreate: link.canCreate, email: link.email, meetings } });
  } catch (e) {
    const msg = e instanceof CalendarError ? e.message : 'Could not reach Google Calendar.';
    const connected = !(e instanceof CalendarError && (e.code === 'revoked' || e.code === 'not_connected'));
    return NextResponse.json({ data: { ready, connected, canCreate: connected && link.canCreate, email: link.email, meetings: [], error: msg } });
  }
}
