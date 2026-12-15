import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { CalendarError, createMeeting } from '@/lib/google/calendar';

export const maxDuration = 30;

const schema = z.object({
  key:      z.string().regex(/^[0-9a-f]{32}$/),
  title:    z.string().trim().min(1, 'Give the meeting a title.').max(200),
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.'),
  time:     z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time.'),
  minutes:  z.number().int().min(10).max(480),
  staffIds: z.array(z.string().max(40)).max(50).default([]),
  guests:   z.array(z.string().trim().toLowerCase().email('One of the guest emails does not look right.').max(200)).max(50).default([]),
  note:     z.string().trim().max(4000).optional(),
});

/**
 * POST: a Google Meet meeting on my own calendar, with people from the team and outside. Google mails the invitations.
 * Only from the Desk itself, never with an API token: it writes to people outside the company.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get('authorization')) return NextResponse.json({ error: 'Not available with an API token.' }, { status: 403 });
  const { user, error } = await requireAuth();
  if (error) return error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const d = p.data;
  const start = new Date(`${d.date}T${d.time}:00+05:30`);
  if (isNaN(+start)) return NextResponse.json({ error: 'Check the date and time.' }, { status: 400 });
  if (+start < Date.now() - 10 * 60_000) return NextResponse.json({ error: 'That time has already passed.' }, { status: 400 });
  const staff = await prisma.user.findMany({ where: { id: { in: d.staffIds }, isActive: true }, select: { id: true, email: true } });
  const guests = [...new Set([...staff.filter((s) => s.id !== user.id).map((s) => (s.email ?? '').toLowerCase()), ...d.guests].filter(Boolean))];
  try {
    const made = await createMeeting(user.id, { key: d.key, title: d.title, start, end: new Date(+start + d.minutes * 60_000), note: d.note, guests });
    return NextResponse.json({ data: { ...made, invited: guests.length } });
  } catch (e) {
    if (!(e instanceof CalendarError)) console.error('create meeting failed', e);
    const known = e instanceof CalendarError;
    return NextResponse.json({ error: known ? e.message : 'Could not reach Google. Check your calendar before trying again.', code: known ? e.code : undefined }, { status: known && e.code !== 'google' ? 409 : 502 });
  }
}
