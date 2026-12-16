import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { runWeeklyStockHealth } from '@/lib/weeklyStockHealthServer';

export const maxDuration = 300;

/** GET /api/cron/stock-health: Mondays 10:45 India time (vercel.json), after the 9 am figures. One inventory health task per brand. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await runWeeklyStockHealth(new Date(), req.nextUrl.searchParams.get('brand') ?? undefined));
}
