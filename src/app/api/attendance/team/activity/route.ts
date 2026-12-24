import { STAFF } from '@/lib/staff';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { getISTMidnight } from '@/lib/attendance';
import { addDays, istDayKey, istStart } from '@/lib/fun/home';
import { calendarClient, listMeetings } from '@/lib/google/calendar';
import { parseDay } from '@/lib/google/teamMeetings';
import { loadActivityFeed } from '@/lib/activity/feed';
import { addEvents, addFeedCounts, addSpans, emptyHours, istNowHour, matchByName, mayOpenActivity, type ActivityDay, type PersonActivity } from '@/lib/activity/heat';
import { closeStaleSessions } from '@/lib/autoAttendance';

/**
 * The team's activity for one India day, hour by hour: clocked-in time, portal actions, meetings, WhatsApp
 * messages and emails. Only people with the "activity" module may read it (an admin without it may not).
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  // A laptop that slept or closed Desk stops counting at its last signal
  await closeStaleSessions(prisma).catch((e) => console.error('closeStaleSessions failed', e));
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true, isActive: true } });
  if (!me?.isActive || !mayOpenActivity(me.moduleAccess)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const now = Date.now();
  const today = istDayKey(new Date(now));
  const date = parseDay(req.nextUrl.searchParams.get('date'), today);
  const from = istStart(date), to = istStart(addDays(date, 1));
  const dayStart = from.getTime();
  const range = { gte: from, lt: to };
  const calendarReady = !!calendarClient();

  const [people, audits, taskMoves, comments, feedResult] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, ...STAFF },
      select: {
        id: true, name: true, email: true, designation: true, avatarUrl: true, calendarLink: true,
        attendance: { where: { date: getISTMidnight(new Date(`${date}T12:00:00+05:30`)) }, select: { sessions: { select: { clockIn: true, clockOut: true } } }, take: 1 },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.auditLog.findMany({ where: { createdAt: range }, select: { actorId: true, createdAt: true } }),
    prisma.taskHistory.findMany({ where: { createdAt: range }, select: { actorId: true, createdAt: true } }),
    prisma.comment.findMany({ where: { createdAt: range }, select: { authorId: true, createdAt: true } }),
    loadActivityFeed(date).then((feed) => ({ feed, state: feed ? ('ok' as const) : ('off' as const) })).catch(() => ({ feed: null, state: 'error' as const })),
  ]);

  const actions = new Map<string, number[]>();
  const note = (id: string, at: Date) => { const list = actions.get(id); if (list) list.push(at.getTime()); else actions.set(id, [at.getTime()]); };
  for (const a of audits) note(a.actorId, a.createdAt);
  for (const t of taskMoves) note(t.actorId, t.createdAt);
  for (const c of comments) note(c.authorId, c.createdAt);

  // WhatsApp counts arrive by the name in the "WhatsApp team" tab; give each to the one portal person it fits.
  const waByUser = new Map<string, Record<string, number>>();
  for (const w of feedResult.feed?.whatsapp ?? []) { const p = matchByName(w.name, people); if (p) waByUser.set(p.id, w.hours); }
  const mailByEmail = new Map((feedResult.feed?.mail ?? []).map((m) => [m.email.toLowerCase(), m.hours]));

  const out = await Promise.all(people.map(async (p): Promise<PersonActivity> => {
    const hours = emptyHours();
    const sessions = p.attendance[0]?.sessions ?? [];
    // A session still open counts up to now (today) or to the end of that day.
    addSpans(hours, 'clockedMins', dayStart, sessions.map((s) => ({ start: s.clockIn.getTime(), end: (s.clockOut ?? new Date(Math.min(now, to.getTime()))).getTime() })));
    addEvents(hours, 'portal', dayStart, actions.get(p.id) ?? []);
    addFeedCounts(hours, 'whatsapp', date, waByUser.get(p.id));
    addFeedCounts(hours, 'mail', date, mailByEmail.get(p.email.toLowerCase()));

    const linked = calendarReady && !!(p.calendarLink as { refreshToken?: string } | null)?.refreshToken;
    if (linked) {
      try {
        const meetings = await listMeetings(p.id, from, to, 50);
        addSpans(hours, 'meetingMins', dayStart, meetings.map((m) => ({ start: Date.parse(m.start), end: Math.min(Date.parse(m.end), date === today ? now : Infinity) })));
      } catch { /* a calendar that cannot be read simply adds nothing */ }
    }
    return { userId: p.id, name: p.name, designation: p.designation, avatarUrl: p.avatarUrl, calendarLinked: linked, whatsappMapped: waByUser.has(p.id), hours };
  }));

  const data: ActivityDay = { date, today, nowHour: date === today ? istNowHour(now) : null, feed: feedResult.state, people: out };
  return NextResponse.json({ data });
}
