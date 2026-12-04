import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { postDailyCelebrations } from '@/lib/slack/mirror';

/**
 * GET /api/cron/slack-daily
 *
 * Posts today's birthdays and work anniversaries to the company Slack channel. It also runs every
 * morning from the offer-reminders cron (so no extra scheduled job is needed); calling it again
 * the same day does nothing. Same auth as the other cron routes.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await postDailyCelebrations());
}
