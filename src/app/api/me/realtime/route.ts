import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { notifyChannel, realtimeConfigured } from '@/lib/realtime';

/** GET — the signed-in person's own channel for instant notification pings (null when not set up). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  return NextResponse.json({ data: { channel: realtimeConfigured() ? notifyChannel(user.id) : null } });
}
