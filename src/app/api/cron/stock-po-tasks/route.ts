import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { createStockPoTasks } from '@/lib/stockPoTasks';

export const maxDuration = 60;

/** GET /api/cron/stock-po-tasks: 10:00 India time on Monday, Wednesday and Thursday (vercel.json), after the morning figures are in. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await createStockPoTasks());
}
