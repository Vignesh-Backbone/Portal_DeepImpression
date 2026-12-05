import { prisma } from '@/lib/prisma';
import { pingUser } from '@/lib/realtime';
import { pushToUser } from '@/lib/push';
import type { NotificationType } from '@prisma/client';
import { mirrorNotificationSoon } from '@/lib/slack/mirror';
import { sendEmail } from '@/lib/mailer';
import { notificationEmailHtml, wantsEmail } from '@/lib/notifyPrefs';

const portalBase = () => (process.env.NEXTAUTH_URL ?? 'https://backbone-dungeon.vercel.app').replace(/\/$/, '');

/** Never let a slow mail server hold the request up for long. */
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

/**
 * The bell notification. It also goes to Slack (when connected) and by email, unless the person
 * turned that kind of email off in Settings → Notifications. Pass `email: false` when the caller
 * already sends its own email for the same thing.
 */
export async function createNotification(
  userId:   string,
  type:     NotificationType,
  title:    string,
  body:     string,
  linkUrl?: string,
  opts:     { email?: boolean } = {},
): Promise<void> {
  try {
    await prisma.notification.create({
      data: { userId, type, title, body, linkUrl: linkUrl ?? null },
    });
    // The bell updates at once (a content-free ping; the browser fetches the notification itself)
    await pingUser(userId);
    // Phone/desktop alert on every device the person turned alerts on for
    await withTimeout(pushToUser(userId, { title, body, url: linkUrl ?? '/notifications', tag: type }), 4500);
    // Slack gets a copy when it is connected (a no-op otherwise); it can never fail the request.
    await mirrorNotificationSoon(userId, type, title, body, linkUrl);
  } catch {
    // Notifications are non-critical — never let a failure here break the main flow
    console.error('[notifications] Failed to create notification for user', userId);
    return;
  }

  if (opts.email === false || !process.env.SMTP_HOST) return;
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, isActive: true, notifyPrefs: true } });
    if (!u?.email || !u.isActive || !wantsEmail(u.notifyPrefs, type)) return;
    const url = linkUrl ? (linkUrl.startsWith('http') ? linkUrl : `${portalBase()}${linkUrl}`) : `${portalBase()}/notifications`;
    await withTimeout(sendEmail({ to: u.email, subject: title, html: notificationEmailHtml(title, body, url) }), 5000);
  } catch (e) {
    console.error('[notifications] email copy failed', userId, (e as Error).message);
  }
}
