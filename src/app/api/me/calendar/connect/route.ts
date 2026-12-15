import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { calendarAuthUrl, calendarClient } from '@/lib/google/calendar';

const STATE_COOKIE = 'di-cal-state';

/** Sends you to Google to let the portal read your calendar events and create the meetings you ask for. */
export async function GET(req: NextRequest) {
  const { error } = await requireAuth();
  if (error) return error;
  const client = calendarClient();
  if (!client) return NextResponse.redirect(new URL(`/settings?tab=calendar&calendarError=${encodeURIComponent('Google sign-in is not set up on the server yet. Ask an admin.')}`, req.nextUrl.origin));
  const state = randomBytes(24).toString('base64url');
  const res = NextResponse.redirect(calendarAuthUrl(client, `${req.nextUrl.origin}/api/me/calendar/callback`, state));
  res.cookies.set({ name: STATE_COOKIE, value: state, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/me/calendar', maxAge: 600 });
  return res;
}
