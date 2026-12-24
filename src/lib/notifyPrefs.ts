import type { NotificationType } from '@prisma/client';

/**
 * Which bell notifications also come by email. Everything always shows in the bell (and Slack when connected);
 * each person chooses, per kind, whether they also want an email. Stored on User.notifyPrefs as { email: { key: boolean } }.
 */
export const EMAIL_KINDS = [
  { key: 'task_assigned',     label: 'Task assigned or updated',   desc: 'A task is assigned or offered to you, a part is done, or it moves to review.' },
  { key: 'task_mentioned',    label: 'Mentions',                   desc: 'Someone @mentions you in a comment.' },
  { key: 'task_due_reminder', label: 'Due tomorrow',               desc: 'The daily reminder for tasks due the next day.' },
  { key: 'leave',             label: 'Leave and attendance',       desc: 'A teammate applies for leave (managers), attendance notices and appeals.' },
  { key: 'reminders',         label: 'Renewals and follow-ups',    desc: 'Subscription renewals and sales follow-ups coming up. Turned off, each one goes on your task board instead.' },
  { key: 'new_announcement',  label: 'Announcements and polls',    desc: 'New announcements, polls, wiki pages and holiday changes.' },
  { key: 'system_alerts',     label: 'Everything else',            desc: 'Birthday wishes, password-vault requests and other portal messages.' },
] as const;

export type EmailKind = (typeof EMAIL_KINDS)[number]['key'];

/** What kind a notification is, for the email choice. */
export function kindOf(type: NotificationType): EmailKind {
  if (type === 'TASK_MENTIONED') return 'task_mentioned';
  if (type === 'TASK_DUE_REMINDER') return 'task_due_reminder';
  if (type.startsWith('TASK_') || type.startsWith('BUG_') || type === 'READY_FOR_QA' || type === 'TESTING_STARTED') return 'task_assigned';
  if (type.startsWith('LEAVE_') || type.startsWith('REGULARIZATION_') || type === 'ATTENDANCE_NOTICE' || type.startsWith('JOINING_DATE_')) return 'leave';
  if (type === 'ANNOUNCEMENT' || type === 'POLL_CREATED' || type === 'WIKI_UPDATED' || type === 'HOLIDAYS_UPDATED') return 'new_announcement';
  return 'system_alerts';
}

/**
 * These already send their own, fuller email from where they happen (leave and regularization decisions,
 * regularization requests), so the bell copy is not emailed again.
 */
const OWN_EMAIL: ReadonlySet<NotificationType> = new Set<NotificationType>([
  'LEAVE_APPROVED', 'LEAVE_REJECTED', 'REGULARIZATION_APPROVED', 'REGULARIZATION_REJECTED', 'REGULARIZATION_REQUEST',
]);

/** How a person hears about new chat messages. All on until turned off; a muted chat stays quiet whatever these say. */
export const CHAT_KINDS = [
  { key: 'popup',  label: 'Pop-up on the chat icon',  desc: 'Shows who wrote and the message, wherever you are on Desk.' },
  { key: 'sound',  label: 'Sound',                    desc: 'A short chime with each pop-up.' },
  { key: 'device', label: 'Phone and desktop alerts', desc: 'An alert on every device where you turned alerts on, even when Desk is closed.' },
] as const;
export type ChatKind = (typeof CHAT_KINDS)[number]['key'];

export interface NotifyPrefs { email?: Partial<Record<EmailKind, boolean>>; chat?: Partial<Record<ChatKind, boolean>> }

export function chatChoices(prefs: unknown): Record<ChatKind, boolean> {
  const chat = (prefs && typeof prefs === 'object' ? (prefs as NotifyPrefs).chat : undefined) ?? {};
  return Object.fromEntries(CHAT_KINDS.map((k) => [k.key, chat[k.key] !== false])) as Record<ChatKind, boolean>;
}

/** Everything is emailed unless the person turned that kind off. */
export function wantsEmail(prefs: unknown, type: NotificationType): boolean {
  if (OWN_EMAIL.has(type)) return false;
  const email = (prefs && typeof prefs === 'object' ? (prefs as NotifyPrefs).email : undefined) ?? {};
  return email[kindOf(type)] !== false;
}

/** For mails that are not a bell notification type (renewal and follow-up reminders): on unless turned off. */
export function wantsEmailKind(prefs: unknown, kind: EmailKind): boolean {
  const email = (prefs && typeof prefs === 'object' ? (prefs as NotifyPrefs).email : undefined) ?? {};
  return email[kind] !== false;
}

/** The full set of choices with defaults filled in, for the Settings page. */
export function emailChoices(prefs: unknown): Record<EmailKind, boolean> {
  const email = (prefs && typeof prefs === 'object' ? (prefs as NotifyPrefs).email : undefined) ?? {};
  return Object.fromEntries(EMAIL_KINDS.map((k) => [k.key, email[k.key] !== false])) as Record<EmailKind, boolean>;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A simple branded email for a bell notification. */
export function notificationEmailHtml(title: string, body: string, url: string | null): string {
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#18181b">
  <div style="background:linear-gradient(135deg,#2B246D,#c026d3);border-radius:14px 14px 0 0;padding:16px 20px;color:#fff;font-weight:700;letter-spacing:.08em;font-size:12px">DEEP IMPRESSION</div>
  <div style="border:1px solid #e4e4e7;border-top:0;border-radius:0 0 14px 14px;padding:20px">
    <h2 style="margin:0 0 8px;font-size:18px">${esc(title)}</h2>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#3f3f46;white-space:pre-line">${esc(body)}</p>
    ${url ? `<a href="${esc(url)}" style="display:inline-block;background:#2B246D;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:10px">Open in the portal</a>` : ''}
    <p style="margin:20px 0 0;font-size:12px;color:#a1a1aa">You can choose which notifications come by email in Settings → Notifications.</p>
  </div>
</div>`;
}
