import { prisma } from '@/lib/prisma';
import { slackCall, slackChannel, slackConfigured, SlackError } from '@/lib/slack/api';
import { istDay } from '@/lib/slack/digest';

// Daily Slack summary of yesterday's Amazon changes (applied and undone), posted by the 08:00 IST amazon-daily job.
// Channel: AMAZON_ADS_SLACK_CHANNEL, else the default SLACK_CHANNEL_ID. Nothing is posted on a day with no changes.

export interface SummaryChange {
  accountName: string; clientName: string; status: string; summary: string; who: string; undoneBy?: string | null;
}

export function buildChangeSummary(day: string, changes: SummaryChange[]): { text: string } | null {
  if (!changes.length) return null;
  const byClient = new Map<string, SummaryChange[]>();
  for (const c of changes) byClient.set(c.clientName, [...(byClient.get(c.clientName) ?? []), c]);
  const label: Record<string, string> = { APPLIED: 'applied', PARTIAL: 'partly applied', FAILED: 'failed', UNDONE: 'undone', UNDO_PARTIAL: 'partly undone' };
  const lines = [`*Amazon Ads changes made through Desk on ${day}* (${changes.length})`];
  for (const [client, list] of byClient) {
    lines.push(`\n*${client}*`);
    for (const c of list) lines.push(`• ${c.accountName}: ${c.summary} - ${label[c.status] ?? c.status.toLowerCase()} by ${c.who}${c.undoneBy ? `, undone by ${c.undoneBy}` : ''}`);
  }
  return { text: lines.join('\n') };
}

export async function postChangeSummary(now = new Date()): Promise<{ posted: boolean; reason?: string; changes?: number }> {
  const today = istDay(now);
  const start = new Date(`${today}T00:00:00+05:30`);
  const from = new Date(start.getTime() - 86_400_000);
  const day = istDay(from);
  const rows = await prisma.amazonChangeLog.findMany({
    where: { OR: [{ appliedAt: { gte: from, lt: start } }, { undoneAt: { gte: from, lt: start } }], status: { in: ['APPLIED', 'PARTIAL', 'FAILED', 'UNDONE', 'UNDO_PARTIAL'] } },
    orderBy: { appliedAt: 'asc' },
  });
  if (!rows.length) return { posted: false, reason: 'no changes', changes: 0 };
  const channel = process.env.AMAZON_ADS_SLACK_CHANNEL?.trim() || slackChannel();
  if (!slackConfigured() || !channel) return { posted: false, reason: 'Slack is not set up', changes: rows.length };

  const [accounts, clients, users] = await Promise.all([
    prisma.amazonAdAccount.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, name: true } }),
    prisma.client.findMany({ where: { id: { in: rows.map((r) => r.clientId) } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.appliedById, r.undoneById].filter((x): x is string => !!x)) } }, select: { id: true, name: true } }),
  ]);
  const name = <T extends { id: string; name: string }>(list: T[], id: string | null) => list.find((x) => x.id === id)?.name ?? '?';
  const msg = buildChangeSummary(day, rows.map((r) => ({
    accountName: name(accounts, r.accountId), clientName: name(clients, r.clientId), status: r.status, summary: r.summary,
    who: name(users, r.appliedById), undoneBy: r.undoneById ? name(users, r.undoneById) : null,
  })))!;

  const key = `amazon-changes:${today}`;
  try { await prisma.slackPostLog.create({ data: { key } }); } catch { return { posted: false, reason: 'already posted today' }; }
  try {
    await slackCall('chat.postMessage', { channel, text: msg.text, unfurl_links: false, unfurl_media: false });
    return { posted: true, changes: rows.length };
  } catch (e) {
    await prisma.slackPostLog.delete({ where: { key } }).catch(() => {});
    return { posted: false, reason: e instanceof SlackError ? e.message : 'Could not reach Slack', changes: rows.length };
  }
}
