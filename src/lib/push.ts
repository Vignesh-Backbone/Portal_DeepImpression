import webpush from 'web-push';
import { isStaging } from '@/lib/env';
import { prisma } from '@/lib/prisma';

/**
 * Phone and desktop alerts (Web Push). Works in Chrome/Edge/Firefox, on Android, and on iPhone once the
 * portal is added to the Home Screen. Needs VAPID keys in the environment:
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (and optionally VAPID_SUBJECT, a mailto: or https: URL).
 * Without them every call here is a silent no-op.
 */

let configured: boolean | null = null;

export function pushConfigured(): boolean {
  if (isStaging()) return false; // no phone alerts from the staging site
  if (configured !== null) return configured;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://backbone-dungeon.vercel.app', pub, priv);
    configured = true;
  } catch (e) {
    console.error('[push] bad VAPID keys', (e as Error).message);
    configured = false;
  }
  return configured;
}

export interface PushMessage { title: string; body: string; url?: string; tag?: string }

/** Sends to every device the person turned alerts on for. Never throws; drops subscriptions the browser says are gone. */
export async function pushToUser(userId: string, msg: PushMessage): Promise<void> {
  if (!pushConfigured()) return;
  try {
    const subs = await prisma.pushSubscription.findMany({ where: { userId } });
    if (!subs.length) return;
    const payload = JSON.stringify({ title: msg.title, body: msg.body.slice(0, 240), url: msg.url ?? '/notifications', tag: msg.tag });
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12, timeout: 4000 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.error('[push] send failed', code ?? (e as Error).message);
      }
    }));
  } catch (e) {
    console.error('[push] failed for user', userId, (e as Error).message);
  }
}
