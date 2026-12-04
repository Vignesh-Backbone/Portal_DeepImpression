import { prisma } from '@/lib/prisma';
import { SlackError, slackCall, slackConfigured } from './api';
import { absoluteUrl, esc, type SlackMessage } from './messages';

// The morning task digest for the team channel. It is built to be scanned in a few seconds:
//   a header and four numbers at the top, then colour-coded sections (red overdue, amber today, blue soon),
//   each grouped by PERSON so every line can be short, and a small bar chart of who has how much open.
// The formatter is pure (no database, no network) so it is easy to test.

export const OPEN_STATUSES = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'] as const;
const MAX_PER_PERSON = 4;
const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export interface DigestTask {
  humanId: string; title: string; priority: string; dueDate: Date | null;
  assignee: { name: string } | null; client: { name: string } | null;
}

/** A calendar day in India as "YYYY-MM-DD". */
export const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const dayNumber = (key: string) => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);

export interface Buckets {
  overdue: (DigestTask & { daysLate: number })[];
  today: DigestTask[];
  soon: (DigestTask & { daysAway: number })[];
  noDate: number;
  owners: { name: string; count: number }[];
  open: number;
}

/** Sorts open tasks into IST calendar-day buckets relative to `now`. */
export function bucketTasks(tasks: DigestTask[], now: Date): Buckets {
  const todayN = dayNumber(istDay(now));
  const out: Buckets = { overdue: [], today: [], soon: [], noDate: 0, owners: [], open: tasks.length };
  const owners = new Map<string, number>();
  const rank = (p: string) => ['P0', 'P1', 'P2', 'P3'].indexOf(p);

  for (const t of tasks) {
    const who = t.assignee?.name ?? 'Unassigned';
    owners.set(who, (owners.get(who) ?? 0) + 1);
    if (!t.dueDate) { out.noDate += 1; continue; }
    const diff = dayNumber(istDay(t.dueDate)) - todayN;
    if (diff < 0) out.overdue.push({ ...t, daysLate: -diff });
    else if (diff === 0) out.today.push(t);
    else if (diff <= 3) out.soon.push({ ...t, daysAway: diff });
  }
  out.overdue.sort((a, b) => b.daysLate - a.daysLate || rank(a.priority) - rank(b.priority) || a.humanId.localeCompare(b.humanId));
  out.today.sort((a, b) => rank(a.priority) - rank(b.priority) || a.humanId.localeCompare(b.humanId));
  out.soon.sort((a, b) => a.daysAway - b.daysAway || rank(a.priority) - rank(b.priority) || a.humanId.localeCompare(b.humanId));
  out.owners = [...owners.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return out;
}

// ── Layout ────────────────────────────────────────────────────────────────────

const COLORS = { overdue: '#E5484D', today: '#F5A524', soon: '#3B82F6', workload: '#8B8D98', clear: '#30A46C' };

const MAX_PEOPLE_PER_SECTION = 10;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const tidyName = (n: string) => n.replace(/\s+/g, ' ').trim(); // the data has some double spaces

/** "[Energyman] Home page" for the client Energyman shows as "Home page": the client is already on the line. */
function cleanTitle(title: string, client: string | undefined): string {
  const m = title.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (m && client && m[1].trim().toLowerCase() === client.trim().toLowerCase() && m[2]) return m[2];
  return title;
}

const mrkdwn = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text: clip(text, 2900) } });

function taskRow(t: DigestTask, tail: string): string {
  const client = t.client?.name ? `  _${esc(tidyName(t.client.name))}_` : '';
  const hot = t.priority === 'P0' ? '  :fire:' : '';
  return `• \`${esc(t.humanId)}\`  ${esc(clip(cleanTitle(t.title, t.client?.name), 60))}${client}${hot}  ${tail}`;
}

/** One block per person: their name and count in bold, then at most a few tasks, then "+N more". */
function peopleBlocks<T extends DigestTask>(list: T[], tail: (t: T) => string, noun: string): unknown[] {
  const groups = new Map<string, T[]>();
  for (const t of list) { const k = t.assignee ? tidyName(t.assignee.name) : 'Unassigned'; groups.set(k, [...(groups.get(k) ?? []), t]); }
  const ordered = [...groups.entries()].sort((a, b) => (a[0] === 'Unassigned' ? 1 : 0) - (b[0] === 'Unassigned' ? 1 : 0) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const hidden = ordered.slice(MAX_PEOPLE_PER_SECTION);
  const blocks = ordered.slice(0, MAX_PEOPLE_PER_SECTION).map(([name, tasks]) => {
    const shown = tasks.slice(0, MAX_PER_PERSON).map((t) => taskRow(t, tail(t)));
    const more = tasks.length - shown.length;
    return mrkdwn(`*${esc(name)}*  ·  ${tasks.length} ${noun}\n${shown.join('\n')}${more > 0 ? `\n      _+${more} more_` : ''}`);
  });
  // Slack allows 50 blocks in a message, so a very long list of people is cut short instead of failing to send.
  if (hidden.length) blocks.push(mrkdwn(`_+ ${hidden.length} more ${hidden.length === 1 ? 'person' : 'people'} with ${hidden.reduce((n, [, t]) => n + t.length, 0)} ${noun}_`));
  return blocks;
}

/** A tiny bar chart in a code block, so the columns line up. */
function workloadChart(owners: { name: string; count: number }[]): string {
  const max = Math.max(...owners.map((o) => o.count), 1);
  const width = Math.min(Math.max(...owners.map((o) => tidyName(o.name).length), 4), 22);
  return owners.map((o) => {
    const name = clip(tidyName(o.name), width).padEnd(width);
    const bar = '█'.repeat(Math.max(1, Math.round((o.count / max) * 12)));
    return `${esc(name)}  ${bar} ${o.count}`;
  }).join('\n');
}

export interface DigestMessage extends SlackMessage { attachments: { color: string; blocks: unknown[] }[] }

/** The message for the channel. `now` decides which day counts as "today" (in India). */
export function buildDigest(tasks: DigestTask[], now: Date, base?: string): DigestMessage {
  const b = bucketTasks(tasks, now);
  const dayLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(now);
  const people = new Set(tasks.map((t) => t.assignee?.name ?? 'Unassigned')).size;
  const text = `Daily task digest: ${b.overdue.length} overdue, ${b.today.length} due today, ${b.soon.length} in the next 3 days`;
  const boardUrl = absoluteUrl('/tasks', base);

  const blocks: unknown[] = [
    { type: 'header', text: { type: 'plain_text', text: 'Daily task digest', emoji: true } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `${dayLabel}  ·  ${b.open} open ${b.open === 1 ? 'task' : 'tasks'}  ·  ${people} ${people === 1 ? 'person' : 'people'}` }] },
  ];
  if (b.open === 0) {
    blocks.push(mrkdwn(':white_check_mark:  *No open tasks.* Nice.'));
    return { text, blocks, attachments: [] };
  }

  blocks.push({
    type: 'section',
    fields: [
      { type: 'mrkdwn', text: `:red_circle:  *Overdue*\n${b.overdue.length}` },
      { type: 'mrkdwn', text: `:large_yellow_circle:  *Due today*\n${b.today.length}` },
      { type: 'mrkdwn', text: `:large_blue_circle:  *Next 3 days*\n${b.soon.length}` },
      { type: 'mrkdwn', text: `:white_circle:  *No due date*\n${b.noDate}` },
    ],
  });
  if (boardUrl) blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open the task board' }, url: boardUrl }] });

  const attachments: DigestMessage['attachments'] = [];
  if (b.overdue.length) {
    attachments.push({ color: COLORS.overdue, blocks: [mrkdwn(`:red_circle:  *Overdue*  ·  ${b.overdue.length}`), ...peopleBlocks(b.overdue, (t) => `*${t.daysLate}d late*`, 'overdue')] });
  }
  if (b.today.length) {
    attachments.push({ color: COLORS.today, blocks: [mrkdwn(`:large_yellow_circle:  *Due today*  ·  ${b.today.length}`), ...peopleBlocks(b.today, () => '', 'due today')] });
  }
  if (b.soon.length) {
    attachments.push({ color: COLORS.soon, blocks: [mrkdwn(`:large_blue_circle:  *Next 3 days*  ·  ${b.soon.length}`), ...peopleBlocks(b.soon, (t) => (t.daysAway === 1 ? '*tomorrow*' : `in ${t.daysAway} days`), 'coming up')] });
  }
  if (!b.overdue.length && !b.today.length && !b.soon.length) {
    attachments.push({ color: COLORS.clear, blocks: [mrkdwn(':white_check_mark:  *Nothing overdue or due in the next 3 days.*')] });
  }
  attachments.push({ color: COLORS.workload, blocks: [mrkdwn(`:busts_in_silhouette:  *Open work by person*\n\`\`\`${workloadChart(b.owners)}\`\`\``)] });
  return { text, blocks, attachments };
}

/** Plain-text version of a digest, for the preview in Settings. */
export function previewText(m: DigestMessage): string {
  const flat = (bs: unknown[]) => (bs as { text?: { text?: string }; fields?: { text: string }[]; elements?: { text?: string }[] }[])
    .map((x) => x.text?.text ?? x.fields?.map((f) => f.text.replace('\n', ': ')).join('   ') ?? x.elements?.map((e) => e.text ?? '').join(' ') ?? '')
    .filter(Boolean).join('\n');
  return [flat(m.blocks), ...m.attachments.map((a) => flat(a.blocks))].join('\n\n');
}

// ── Database and Slack side ───────────────────────────────────────────────────

export const digestChannel = () => process.env.DIGEST_CHANNEL_ID?.trim() || 'C0C9YE4HS6R';
export const digestCronEnabled = () => process.env.DIGEST_CRON_ENABLED?.trim() === 'true';

/** Open tasks that may be shown in a shared channel: not deleted, and not private. */
export async function loadDigestTasks(): Promise<DigestTask[]> {
  return prisma.task.findMany({
    where: { status: { in: [...OPEN_STATUSES] }, deletedAt: { isSet: false }, NOT: { isPrivate: true } },
    select: { humanId: true, title: true, priority: true, dueDate: true, assignee: { select: { name: true } }, client: { select: { name: true } } },
  });
}

export interface DigestResult { posted: boolean; reason?: string; preview?: string; counts?: { open: number; overdue: number; today: number; soon: number } }

/**
 * Builds the digest and (unless dryRun) posts it once. It goes to the digest channel, or to `to`
 * (a Slack member id) when an admin wants a private preview. Links are never expanded into big cards.
 */
export async function postDailyDigest(opts: { dryRun?: boolean; now?: Date; to?: string } = {}): Promise<DigestResult> {
  const now = opts.now ?? new Date();
  const tasks = await loadDigestTasks();
  const b = bucketTasks(tasks, now);
  const counts = { open: b.open, overdue: b.overdue.length, today: b.today.length, soon: b.soon.length };
  const m = buildDigest(tasks, now);
  if (opts.dryRun) return { posted: false, reason: 'dry run', counts, preview: previewText(m) };

  if (!slackConfigured()) { console.error('[digest] skipped: SLACK_BOT_TOKEN is not set'); return { posted: false, reason: 'Slack is not connected', counts }; }
  const channel = opts.to ?? digestChannel();
  try {
    await slackCall('chat.postMessage', { channel, text: m.text, blocks: m.blocks, attachments: m.attachments, unfurl_links: false, unfurl_media: false });
    console.log(`[digest] posted to ${channel}: ${counts.open} open, ${counts.overdue} overdue, ${counts.today} due today, ${counts.soon} soon`);
    return { posted: true, counts };
  } catch (e) {
    const code = e instanceof SlackError ? e.code : 'unknown';
    console.error(`[digest] failed to post to ${channel}: ${code}`);
    if (code === 'not_in_channel' || code === 'channel_not_found') {
      console.error('[digest] hint: the bot must be invited to the channel. In Slack open it and type /invite @Deep Impression Portal (private channels need the invite too).');
    }
    return { posted: false, reason: e instanceof SlackError ? e.message : 'Could not reach Slack', counts };
  }
}

/** What the scheduled job runs: respects the on/off switch and never posts twice for the same day. */
export async function runDigestCron(now = new Date()): Promise<DigestResult> {
  if (!digestCronEnabled()) { console.log('[digest] skipped: DIGEST_CRON_ENABLED is not "true"'); return { posted: false, reason: 'disabled' }; }
  const key = `digest:${istDay(now)}`;
  try { await prisma.slackPostLog.create({ data: { key } }); } catch { return { posted: false, reason: 'already posted today' }; }
  const r = await postDailyDigest({ now });
  if (!r.posted) await prisma.slackPostLog.delete({ where: { key } }).catch(() => {}); // let a retry post it
  return r;
}
