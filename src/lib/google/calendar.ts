/**
 * Each person's own Google Calendar: read for the meeting "flights", and written to only when they create a Google
 * Meet meeting from Desk. Uses the same Google OAuth client as "Connect Google Drive" (GOOGLE_DRIVE_CLIENT_ID/SECRET).
 * Links made before 15 Dec 2026 are read-only (canCreate false) until the person connects again.
 */
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';
import { emailFromIdToken, oauthClient, type OAuthClient } from '@/lib/google/driveOAuth';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const WRITE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const CALENDAR_SCOPES = `openid email ${WRITE_SCOPE}`;

export class CalendarError extends Error {
  constructor(message: string, public code: 'not_configured' | 'not_connected' | 'revoked' | 'read_only' | 'google') { super(message); }
}

export interface CalendarLink { refreshToken: string; email: string | null; connectedAt: string; canCreate: boolean }

export function calendarClient(): OAuthClient | null { return oauthClient(); }

export function calendarAuthUrl(client: OAuthClient, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: client.id, redirect_uri: redirectUri, response_type: 'code', scope: CALENDAR_SCOPES, state,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false',
  });
  return `${AUTH}?${q.toString()}`;
}

async function postForm(url: string, body: Record<string, string>) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => ({})) as Record<string, string | number | undefined>;
  return { ok: res.ok, status: res.status, json };
}

export async function exchangeCalendarCode(client: OAuthClient, code: string, redirectUri: string): Promise<{ refreshToken: string; email: string | null; canCreate: boolean }> {
  const r = await postForm(TOKEN, { code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  if (!r.ok) throw new CalendarError(`Google refused the sign-in: ${r.json.error_description ?? r.json.error ?? r.status}`, 'google');
  const refreshToken = r.json.refresh_token as string | undefined;
  if (!refreshToken) throw new CalendarError('Google did not give lasting access. Remove the portal at myaccount.google.com/permissions and connect again.', 'google');
  const granted = String(r.json.scope ?? '').split(' ');
  if (!granted.includes(WRITE_SCOPE)) throw new CalendarError('Google was not allowed to open your calendar. Connect again and leave the calendar box ticked.', 'google');
  return { refreshToken, email: emailFromIdToken(r.json.id_token as string | undefined), canCreate: true };
}

export async function saveCalendarLink(userId: string, refreshToken: string, email: string | null, canCreate: boolean) {
  const link = { refreshToken: encryptToken(refreshToken), email, canCreate, connectedAt: new Date().toISOString() };
  await prisma.user.update({ where: { id: userId }, data: { calendarLink: link } });
  tokens.delete(userId);
}

export async function loadCalendarLink(userId: string): Promise<CalendarLink | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { calendarLink: true } });
  const raw = u?.calendarLink as { refreshToken?: string; email?: string | null; connectedAt?: string; canCreate?: boolean } | null | undefined;
  if (!raw?.refreshToken) return null;
  try { return { refreshToken: decryptToken(raw.refreshToken), email: raw.email ?? null, connectedAt: raw.connectedAt ?? '', canCreate: raw.canCreate === true }; } catch { return null; }
}

export async function clearCalendarLink(userId: string) {
  const link = await loadCalendarLink(userId);
  if (link) await fetch(`${REVOKE}?token=${encodeURIComponent(link.refreshToken)}`, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  await prisma.user.update({ where: { id: userId }, data: { calendarLink: null } });
  tokens.delete(userId);
}

// Short-lived access tokens, kept in memory per person
const tokens = new Map<string, { token: string; exp: number }>();

async function accessToken(userId: string): Promise<string> {
  const hit = tokens.get(userId);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const client = calendarClient();
  if (!client) throw new CalendarError('Google sign-in is not set up on the server yet.', 'not_configured');
  const link = await loadCalendarLink(userId);
  if (!link) throw new CalendarError('Google Calendar is not connected.', 'not_connected');
  const r = await postForm(TOKEN, { refresh_token: link.refreshToken, client_id: client.id, client_secret: client.secret, grant_type: 'refresh_token' });
  if (!r.ok || !r.json.access_token) {
    if (r.json.error === 'invalid_grant') { await prisma.user.update({ where: { id: userId }, data: { calendarLink: null } }); throw new CalendarError('Calendar access was withdrawn. Connect it again in Settings.', 'revoked'); }
    throw new CalendarError(`Google refused: ${r.json.error_description ?? r.status}`, 'google');
  }
  const token = r.json.access_token as string;
  tokens.set(userId, { token, exp: Date.now() + Number(r.json.expires_in ?? 3600) * 1000 });
  return token;
}

export interface Meeting {
  id: string; title: string; start: string; end: string;
  meetLink: string | null; location: string | null; organizer: string | null; attendees: number;
  /** Marked Private (or Confidential) in Google Calendar by its owner. */
  private: boolean;
}

interface GEvent {
  id: string; recurringEventId?: string; status?: string; visibility?: string; summary?: string; hangoutLink?: string; location?: string; htmlLink?: string;
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  organizer?: { displayName?: string; email?: string }; attendees?: { self?: boolean; responseStatus?: string; email?: string; displayName?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}

/** Timed meetings from `from` to `to` on the primary calendar (all-day events and declined ones are skipped). */
export async function listMeetings(userId: string, from: Date, to: Date, max = 25): Promise<Meeting[]> {
  const token = await accessToken(userId);
  const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(max) });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    if (res.status === 401) tokens.delete(userId);
    throw new CalendarError(`Google Calendar said ${res.status}.`, 'google');
  }
  const json = await res.json() as { items?: GEvent[] };
  return (json.items ?? [])
    .filter((e) => e.status !== 'cancelled' && e.start?.dateTime && e.end?.dateTime)
    .filter((e) => !(e.attendees ?? []).some((a) => a.self && a.responseStatus === 'declined'))
    .map((e) => ({
      id: e.id,
      title: e.summary?.trim() || 'Meeting',
      start: e.start!.dateTime!,
      end: e.end!.dateTime!,
      meetLink: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? null,
      location: e.location ?? null,
      organizer: e.organizer?.displayName ?? e.organizer?.email ?? null,
      attendees: e.attendees?.length ?? 0,
      private: e.visibility === 'private' || e.visibility === 'confidential',
    }));
}

/** Meetings with their guests' emails, for spotting sales meetings (own calendar, declined and cancelled ones left out). */
export async function listEventsWithGuests(userId: string, from: Date, to: Date, max = 100): Promise<{ id: string; title: string; start: string; guests: { email: string; name: string | null }[]; link: string | null; recurring: boolean }[]> {
  const token = await accessToken(userId);
  const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(max) });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) { if (res.status === 401) tokens.delete(userId); throw new CalendarError(`Google Calendar said ${res.status}.`, 'google'); }
  const json = await res.json() as { items?: GEvent[] };
  return (json.items ?? [])
    .filter((e) => e.status !== 'cancelled' && e.start?.dateTime && e.visibility !== 'private' && e.visibility !== 'confidential')
    .filter((e) => !(e.attendees ?? []).some((a) => a.self && a.responseStatus === 'declined'))
    .map((e) => ({
      id: e.id, title: e.summary?.trim() || 'Meeting', start: e.start!.dateTime!, link: e.htmlLink ?? null, recurring: !!e.recurringEventId,
      guests: (e.attendees ?? []).filter((a) => a.email).map((a) => ({ email: a.email!.toLowerCase(), name: a.displayName ?? null })),
    }));
}

export interface NewMeeting {
  /** 32 hex characters made by the form: the same press sent twice makes one meeting. */
  key: string;
  title: string; start: Date; end: Date; note?: string | null; guests: string[];
}

/** Puts a meeting with a Google Meet link on the person's calendar; Google mails the invitation to every guest. */
export async function createMeeting(userId: string, m: NewMeeting): Promise<{ meetLink: string | null; eventLink: string | null }> {
  const link = await loadCalendarLink(userId);
  if (!link) throw new CalendarError('Connect your Google Calendar first.', 'not_connected');
  if (!link.canCreate) throw new CalendarError('Connect your Google Calendar once more, so Desk may create meetings.', 'read_only');
  const token = await accessToken(userId);
  const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const call = (url: string, init?: RequestInit) => fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) });
  let res = await call(`${base}?conferenceDataVersion=1&sendUpdates=all`, {
    method: 'POST',
    body: JSON.stringify({
      id: m.key, summary: m.title, description: m.note || undefined,
      start: { dateTime: m.start.toISOString(), timeZone: 'Asia/Kolkata' }, end: { dateTime: m.end.toISOString(), timeZone: 'Asia/Kolkata' },
      attendees: m.guests.map((email) => ({ email })),
      conferenceData: { createRequest: { requestId: m.key, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    }),
  });
  if (res.status === 409) res = await call(`${base}/${m.key}`); // this press already made it
  if (!res.ok) {
    if (res.status === 401) tokens.delete(userId);
    const why = (await res.json().catch(() => null) as { error?: { message?: string } } | null)?.error?.message;
    throw new CalendarError(`Google did not create the meeting${why ? `: ${why}` : ` (${res.status})`}.`, 'google');
  }
  let e = await res.json() as GEvent;
  const meetOf = (x: GEvent) => x.hangoutLink ?? x.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? null;
  // Google sometimes needs a moment to make the Meet link
  for (let i = 0; i < 3 && !meetOf(e); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const again = await call(`${base}/${m.key}`);
    if (again.ok) e = await again.json() as GEvent;
  }
  return { meetLink: meetOf(e), eventLink: e.htmlLink ?? null };
}
