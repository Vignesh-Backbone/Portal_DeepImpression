import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { connectionSummary } from '@/lib/amazon/connection';
import { housekeep, queueDailyForAll } from '@/lib/amazon/reportJobs';

export const maxDuration = 60;

/**
 * GET /api/cron/amazon-daily - 08:00 IST. Queues yesterday's reports for every tracked account (and the first-connect
 * history for new ones), then tidies storage: weeks older than 60 days rolled up, anything older than 13 months removed.
 * The 15-minute amazon-reports worker does the Amazon calls.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try {
    const connection = await connectionSummary();
    if (!connection.connected) return NextResponse.json({ skipped: 'Amazon Ads is not connected', state: connection.state });
    const queued = await queueDailyForAll();
    const tidy = await housekeep(new Date(), 35_000);
    return NextResponse.json({ ...queued, tidy, consentDaysLeft: connection.daysLeft });
  } catch (e) {
    console.error('amazon-daily', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
