import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { runWorker } from '@/lib/amazon/reportJobs';

export const maxDuration = 60;

/** GET /api/cron/amazon-reports - six daily runs (03-11 UTC; Hobby allows only daily crons): submit queued Amazon reports, check pending ones, save finished ones. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await runWorker(50_000));
  } catch (e) {
    console.error('amazon-reports', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
