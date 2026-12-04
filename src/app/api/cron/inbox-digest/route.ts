import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { runInboxDigest } from '@/lib/slack/inboxDigest';

/**
 * GET /api/cron/inbox-digest
 *
 * Sends each person one Slack DM listing the Task Inbox tasks (filed from Fathom meetings and WhatsApp)
 * created since the previous digest. Scheduled by .github/workflows/inbox-digest.yml for 09:30 and 17:30 India time. Never sends
 * twice for the same slot. Same auth as the other cron routes.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await runInboxDigest());
}
