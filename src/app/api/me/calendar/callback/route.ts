import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { safeEqual } from '@/lib/meta/crypto';
import { CalendarError, calendarClient, exchangeCalendarCode, saveCalendarLink } from '@/lib/google/calendar';

const STATE_COOKIE = 'di-cal-state';

/** Google sends you back here; the portal keeps access to your calendar events. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const back = (msg?: string) => {
    const res = NextResponse.redirect(new URL(msg ? `/settings?tab=calendar&calendarError=${encodeURIComponent(msg)}` : '/settings?tab=calendar&calendar=connected', origin));
    res.cookies.set({ name: STATE_COOKIE, value: '', path: '/api/me/calendar', maxAge: 0 });
    return res;
  };
  const { user, error } = await requireAuth();
  if (error) return error;

  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return back(sp.get('error') === 'access_denied' ? 'You did not approve it, so nothing changed.' : `Google said: ${sp.get('error')}`);
  const expected = req.cookies.get(STATE_COOKIE)?.value;
  const state = sp.get('state');
  if (!expected || !state || !safeEqual(expected, state)) return back('That sign-in expired. Press "Connect Google Calendar" again.');
  const code = sp.get('code');
  const client = calendarClient();
  if (!code || !client) return back('Google did not send back what was needed. Please try again.');

  try {
    const { refreshToken, email, canCreate } = await exchangeCalendarCode(client, code, `${origin}/api/me/calendar/callback`);
    await saveCalendarLink(user.id, refreshToken, email, canCreate);
    return back();
  } catch (e) {
    console.error('calendar connect failed', e);
    return back(e instanceof CalendarError ? e.message : 'Could not connect Google Calendar. Please try again.');
  }
}
