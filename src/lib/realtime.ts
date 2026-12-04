import { createHmac } from 'crypto';

/**
 * Instant "you have something new" pings over Supabase Realtime broadcast.
 *
 * The portal's data lives in MongoDB, so Supabase can't watch the table itself. Instead the server sends a
 * tiny broadcast to a per-person channel the moment a notification is created, and the browser then fetches
 * the real notification through the normal signed-in API.
 *
 * Privacy: the ping carries no content at all, and the channel name is an HMAC of the user id with the
 * portal's secret, so it can't be guessed. Even someone listening on it would only learn "something arrived".
 */

const SECRET = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? '';

/** The private-by-obscurity channel for one person. Only handed out to that person (see /api/me/realtime). */
export function notifyChannel(userId: string): string {
  const h = createHmac('sha256', SECRET()).update(`notify:${userId}`).digest('hex').slice(0, 32);
  return `notify-${h}`;
}

export function realtimeConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return !!(url.startsWith('https://') && !url.includes('your-supabase') && process.env.SUPABASE_SERVICE_ROLE_KEY && SECRET());
}

/** Sends the ping. Never throws and never waits more than 2.5 seconds. */
export async function pingUser(userId: string, event: 'notification' = 'notification'): Promise<void> {
  if (!realtimeConfigured()) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({ messages: [{ topic: notifyChannel(userId), event, payload: { at: Date.now() } }] }),
      signal: ctrl.signal,
    });
  } catch {
    // Instant updates are a nicety; the bell still refreshes every minute on its own.
  } finally {
    clearTimeout(timer);
  }
}
