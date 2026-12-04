import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { clearCalendarLink } from '@/lib/google/calendar';

/** Forget my Google Calendar (and tell Google to withdraw the access). */
export async function POST() {
  const { user, error } = await requireAuth();
  if (error) return error;
  await clearCalendarLink(user.id);
  return NextResponse.json({ data: { disconnected: true } });
}
