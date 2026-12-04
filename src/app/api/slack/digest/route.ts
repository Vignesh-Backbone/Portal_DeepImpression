import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { digestChannel, postDailyDigest } from '@/lib/slack/digest';
import { resolveSlackUserId } from '@/lib/slack/mirror';

// Admin only. Three ways to try the task digest:
//   dryRun  -> just show the text, send nothing
//   toMe    -> send it as a private Slack message to the admin who clicked (to see how it looks)
//   neither -> post it to the digest channel right now
// The scheduled job has its own on/off switch; this route ignores it because an admin asked.
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;

  const parsed = z.object({ dryRun: z.boolean().optional(), toMe: z.boolean().optional() }).safeParse(await req.json().catch(() => ({})));
  const dryRun = parsed.success && parsed.data.dryRun === true;
  const toMe = parsed.success && parsed.data.toMe === true;

  let to: string | undefined;
  if (toMe && !dryRun) {
    const me = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, email: true, slackUserId: true, slackLookupAt: true } });
    const slackId = me ? await resolveSlackUserId(me, true).catch(() => null) : null;
    if (!slackId) return NextResponse.json({ error: `No Slack member was found for ${me?.email ?? 'your email'}, so the preview cannot be sent to you.` }, { status: 400 });
    to = slackId;
  }

  const r = await postDailyDigest({ dryRun, to });
  if (!dryRun) await createAuditLog(user.id, 'SLACK_DIGEST_SENT_MANUALLY', user.id, 'Slack', { Digest: { before: null, after: r.posted ? (to ? 'sent to the admin as a preview' : `posted to ${digestChannel()}`) : `not posted: ${r.reason}` } });
  return NextResponse.json({ data: r }, { status: dryRun || r.posted ? 200 : 502 });
}
