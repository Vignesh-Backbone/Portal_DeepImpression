import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { scanSalesSignals } from '@/lib/finance/salesSignalsServer';

export const maxDuration = 60;

/**
 * GET /api/cron/sales-signals: twice a day (vercel.json). Reads the admins' calendars, tasks and meeting minutes for
 * sales hints: moves a lead that a guest's email ties to it, and asks "Add to sales funnel?" for everything else.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try { return NextResponse.json(await scanSalesSignals()); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
