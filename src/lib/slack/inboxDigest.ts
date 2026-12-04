import { prisma } from '@/lib/prisma';
import { SlackError, slackCall, slackConfigured } from './api';
import { resolveSlackUserId } from './mirror';
import { absoluteUrl, esc, type SlackMessage } from './messages';

// The Task Inbox digest: tasks that the harvesters (Fathom meetings, WhatsApp) file as PRIVATE tasks for
// their owner. Creating a task for yourself never notifies you (see api/tasks), so this sends one Slack DM
// from the portal's bot at 09:30 and 17:30 India time with everything filed since the previous digest.
// A bot message is never "from you", so Slack really pings. The pure parts are easy to test.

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

/** One person's digest: a line per task, a count, and a button to the board. */
export function buildInboxDigest(tasks: InboxTask[], slot: InboxSlot, base?: string): SlackMessage {
  const when = slot === 'am' ? 'Morning' : 'Evening';
  const n = tasks.length;
  const text = `:inbox_tray: Task Inbox — ${when.toLowerCase()} digest: ${n} new ${n === 1 ? 'task' : 'tasks'} filed for you`;
  const shown = tasks.slice(0, MAX_LINES).map((t) => {
    const client = t.client?.name ? `  _${esc(t.client.name.replace(/\s+/g, ' ').trim())}_` : '';
    const due = t.dueDate ? `  ·  due ${new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(t.dueDate)}` : '';
    return `• \`${esc(t.humanId)}\`  ${esc(clip(t.title, 90))}${client}  ·  ${inboxSource(t.description)}${due}`;
  });
  const more = n - shown.length;
  const blocks: unknown[] = [
    { type: 'header', text: { type: 'plain_text', text: `Task Inbox — ${when} digest`, emoji: true } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `${n} new private ${n === 1 ? 'task' : 'tasks'} filed from your meetings and WhatsApp. Delete any you don't want.` }] },
    { type: 'section', text: { type: 'mrkdwn', text: `${shown.join('\n')}${more > 0 ? `\n_+${more} more_` : ''}` } },
  ];
  const url = absoluteUrl('/tasks', base);
  if (url) blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open my tasks' }, url }] });
  return { text, blocks };
}

export interface InboxResult { sent: number; people: number; reason?: string }

/** Sends the digest due at `now`. Safe to run twice: each person gets at most one message per slot per day. */
export async function runInboxDigest(now = new Date()): Promise<InboxResult> {
  if (!slackConfigured()) return { sent: 0, people: 0, reason: 'Slack not configured' };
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
      assignee: { select: { id: true, email: true, isActive: true, slackUserId: true, slackLookupAt: true, slackMuted: true } },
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
    if (!user.isActive || user.slackMuted) continue;
    const key = `inbox-digest:${w.day}:${w.slot}:${user.id}`;
    try { await prisma.slackPostLog.create({ data: { key } }); } catch { continue; } // already sent for this slot
    try {
      const slackId = await resolveSlackUserId(user);
      if (!slackId) throw new SlackError('no Slack account for this person', 'users_not_found');
      const m = buildInboxDigest(tasks, w.slot);
      await slackCall('chat.postMessage', { channel: slackId, text: m.text, blocks: m.blocks });
      sent += 1;
    } catch (e) {
      console.error('[slack] could not send the inbox digest', (e as Error).message);
      await prisma.slackPostLog.delete({ where: { key } }).catch(() => {}); // let a retry send it
    }
  }
  return { sent, people: byPerson.size };
}
