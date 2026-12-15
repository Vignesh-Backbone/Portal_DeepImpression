import webpush from 'web-push';
import { isStaging } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';

/**
 * Phone and desktop alerts (Web Push). Works in Chrome/Edge/Firefox, on Android, and on iPhone once the
 * portal is added to the Home Screen. Signed with the VAPID key pair in the environment when there is one
 * (NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, optionally VAPID_SUBJECT); otherwise Desk makes its own pair once
 * and keeps it in the company settings, the private half encrypted.
 */

let publicKey: string | null = null;

async function ownKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => {
    const row = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { pushKeys: true } });
    return row?.pushKeys as { publicKey?: string; privateKey?: string } | null | undefined;
  };
  let k = await read();
  if (!k?.publicKey || !k.privateKey) {
    const made = webpush.generateVAPIDKeys();
    const pushKeys = { publicKey: made.publicKey, privateKey: encryptToken(made.privateKey) };
    await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: { pushKeys }, create: { id: 'singleton', pushKeys } });
    k = await read(); // what is stored wins, should two requests have made a pair at once
  }
  return { publicKey: k!.publicKey!, privateKey: decryptToken(k!.privateKey!) };
}

/** The public key browsers subscribe with, or null when alerts cannot be sent (staging, or the keys cannot be read). */
export async function pushKey(): Promise<string | null> {
  if (isStaging()) return null; // no phone alerts from the staging site
  if (publicKey) return publicKey;
  try {
    const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
    const k = pub && priv ? { publicKey: pub, privateKey: priv } : await ownKeys();
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://app.backboneindia.com', k.publicKey, k.privateKey);
    return (publicKey = k.publicKey);
  } catch (e) {
    console.error('[push] no usable keys', (e as Error).message);
    return null;
  }
}

export interface PushMessage { title: string; body: string; url?: string; tag?: string }

/** Sends to every device the person turned alerts on for. Never throws; drops subscriptions the browser says are gone. */
export async function pushToUser(userId: string, msg: PushMessage): Promise<void> {
  try {
    const subs = await prisma.pushSubscription.findMany({ where: { userId } });
    if (!subs.length || !(await pushKey())) return;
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
