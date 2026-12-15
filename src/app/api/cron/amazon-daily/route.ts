import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { connectionSummary } from '@/lib/amazon/connection';
import { housekeep, queueDailyForAll } from '@/lib/amazon/reportJobs';
import { postChangeSummary } from '@/lib/amazon/changes/slack';

export const maxDuration = 60;

/**
 * GET /api/cron/amazon-daily - 08:00 IST. Queues yesterday's reports for every tracked account (and the first-connect
 * history for new ones), then tidies storage: weeks older than 60 days rolled up, anything older than 13 months removed.
 * Also posts yesterday's Amazon changes to Slack. The amazon-reports worker (six daily runs) does the Amazon calls.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try {
    const slack = await postChangeSummary().catch((e) => ({ posted: false, reason: (e as Error).message }));
    const connection = await connectionSummary();
    if (!connection.connected) return NextResponse.json({ skipped: 'Amazon Ads is not connected', state: connection.state, slack });
    const queued = await queueDailyForAll();
    const tidy = await housekeep(new Date(), 35_000);
    return NextResponse.json({ ...queued, tidy, slack, consentDaysLeft: connection.daysLeft });
  } catch (e) {
    console.error('amazon-daily', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
