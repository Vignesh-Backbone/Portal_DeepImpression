import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';

// The Task Inbox digest: tasks that the harvesters (Fathom meetings, WhatsApp) file as PRIVATE tasks for
// their owner. Creating a task for yourself never notifies you (see api/tasks), so at 09:30 and 17:30 India
// time this sends each person one Desk notification listing everything filed since the previous digest.
// That notification rings the bell, alerts their devices and is emailed; Slack gets a copy only when it
// is connected, so the digest no longer depends on Slack. The pure parts are easy to test.

const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const AM_MIN = 9 * 60 + 30;   // 09:30 IST
const PM_MIN = 17 * 60 + 30;  // 17:30 IST
const MAX_LINES = 25;

export type InboxSlot = 'am' | 'pm';
export interface InboxWindow { slot: InboxSlot; day: string; start: Date; end: Date }

const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
/** The instant of HH:MM IST on a calendar day "YYYY-MM-DD". */
const istInstant = (day: string, minutes: number) => new Date(Date.parse(`${day}T00:00:00Z`) + minutes * 60_000 - IST_MS);

/**
 * Which digest this run is, and the exact span of time it covers. The span ends at the digest's own
 * time (not at "now"), so a late cron run neither loses nor repeats a task:
 *   09:30 digest covers yesterday 17:30 up to 09:30; 17:30 digest covers 09:30 up to 17:30.
 * Runs between midnight and 09:00 IST count as the previous day's evening digest.
 */
export function inboxWindow(now: Date): InboxWindow {
  const day = istDay(now);
  const mins = Math.floor(((now.getTime() + IST_MS) % DAY_MS) / 60_000);
  if (mins < 9 * 60) {
    const prev = istDay(new Date(now.getTime() - DAY_MS));
    return { slot: 'pm', day: prev, start: istInstant(prev, AM_MIN), end: istInstant(prev, PM_MIN) };
  }
  if (mins < 14 * 60) {
    const prev = istDay(new Date(now.getTime() - DAY_MS));
    return { slot: 'am', day, start: istInstant(prev, PM_MIN), end: istInstant(day, AM_MIN) };
  }
  return { slot: 'pm', day, start: istInstant(day, AM_MIN), end: istInstant(day, PM_MIN) };
}

/** Harvested tasks say where they came from at the start of their description. */
const SOURCE = /^(From Fathom|WhatsApp)\b/;
export const isInboxTask = (description: string | null | undefined) => !!description && SOURCE.test(description.trim());
export const inboxSource = (description: string | null | undefined): string => (/^From Fathom/.test((description ?? '').trim()) ? 'Fathom' : 'WhatsApp');

export interface InboxTask {
  humanId: string; title: string; description: string | null; dueDate: Date | null;
  client: { name: string } | null;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fmtDue = (d: Date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(d);

export interface InboxNotice { title: string; body: string }

/** One person's digest as a Desk notification: a title with the count, then a line per task. */
export function buildInboxNotice(tasks: InboxTask[], slot: InboxSlot): InboxNotice {
  const n = tasks.length;
  const when = slot === 'am' ? 'Morning' : 'Evening';
  const title = `${when} Task Inbox: ${n} new ${n === 1 ? 'task' : 'tasks'} from your meetings and WhatsApp`;
  const lines = tasks.slice(0, MAX_LINES).map((t) => {
    const client = t.client?.name ? ` · ${t.client.name.replace(/\s+/g, ' ').trim()}` : '';
    const due = t.dueDate ? ` · due ${fmtDue(t.dueDate)}` : '';
    return `• ${t.humanId} ${clip(t.title, 90)}${client} · ${inboxSource(t.description)}${due}`;
  });
  const more = n - lines.length;
  const body = `${lines.join('\n')}${more > 0 ? `\n+${more} more` : ''}\nThey are private to you. Delete any you don't want.`;
  return { title, body };
}

export interface InboxResult { sent: number; people: number; reason?: string }

/** Sends the digest due at `now`. Safe to run twice: each person gets at most one message per slot per day. */
export async function runInboxDigest(now = new Date()): Promise<InboxResult> {
  const w = inboxWindow(now);

  const rows = await prisma.task.findMany({
    where: {
      deletedAt: null, isPrivate: true,
      createdAt: { gte: w.start, lt: w.end },
      assigneeId: { not: null },
      OR: [{ description: { startsWith: 'From Fathom' } }, { description: { startsWith: 'WhatsApp' } }],
    },
    orderBy: { createdAt: 'asc' },
    select: {
      humanId: true, title: true, description: true, dueDate: true, assigneeId: true, reporterId: true,
      client: { select: { name: true } },
      assignee: { select: { id: true, isActive: true } },
    },
  });

  // Only tasks someone filed for themselves (the harvest); tasks other people assigned already notify through the portal.
  const mine = rows.filter((r) => r.assignee && r.assigneeId === r.reporterId && isInboxTask(r.description));
  const byPerson = new Map<string, { user: NonNullable<(typeof mine)[number]['assignee']>; tasks: InboxTask[] }>();
  for (const r of mine) {
    const g = byPerson.get(r.assignee!.id) ?? { user: r.assignee!, tasks: [] };
    g.tasks.push({ humanId: r.humanId, title: r.title, description: r.description, dueDate: r.dueDate, client: r.client });
    byPerson.set(r.assignee!.id, g);
  }

  let sent = 0;
  for (const { user, tasks } of byPerson.values()) {
    if (!user.isActive) continue;
    const key = `inbox-digest:${w.day}:${w.slot}:${user.id}`;
    try { await prisma.slackPostLog.create({ data: { key } }); } catch { continue; } // already sent for this slot
    const m = buildInboxNotice(tasks, w.slot);
    // The bell, a phone/desktop alert, an email (unless turned off in Settings → Notifications)
    // and a Slack copy when Slack is connected. It never throws.
    await createNotification(user.id, 'TASK_ASSIGNED', m.title, m.body, '/tasks');
    sent += 1;
  }
  return { sent, people: byPerson.size };
}
