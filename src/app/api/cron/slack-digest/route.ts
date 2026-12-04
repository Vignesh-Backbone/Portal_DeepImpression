import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { runDigestCron } from '@/lib/slack/digest';

/**
 * GET /api/cron/slack-digest
 *
 * The morning task digest for the team's Slack channel. Scheduled in vercel.json for 09:15 India time,
 * Monday to Saturday. Only runs when DIGEST_CRON_ENABLED is "true", and never posts twice for one day.
 * Same auth as the other cron routes: Vercel Cron's `Authorization: Bearer <CRON_SECRET>`, or the
 * `x-cron-secret` header / `?secret=`.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  const r = await runDigestCron();
  return NextResponse.json({ posted: r.posted, reason: r.reason ?? null, counts: r.counts ?? null });
}
