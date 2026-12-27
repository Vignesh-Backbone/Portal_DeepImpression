import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { spCredentials } from '@/lib/amazon/sp/config';
import { queueDaily, runSpWorker, tidy } from '@/lib/amazon/sp/pull/jobs';

export const maxDuration = 300;

/**
 * GET /api/cron/amazon-sp - every half hour. Once per store day it lines up each connected seller and vendor account's
 * reports (sales, orders, stock, returns, payouts); every run it asks Amazon for queued reports and saves finished ones.
 * A run with nothing to do costs three small database reads.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try {
    if (!spCredentials()) return NextResponse.json({ skipped: 'The Amazon seller app keys are not set.' });
    const queued = await queueDaily();
    const worker = await runSpWorker(240_000);
    const cleaned = queued.queued ? await tidy() : null;
    return NextResponse.json({ ...queued, worker, cleaned });
  } catch (e) {
    console.error('amazon-sp', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
