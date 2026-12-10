import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { createMonthlyPlanTasks } from '@/lib/monthlyPlanTasks';

/** GET /api/cron/monthly-plan-tasks: 10:00 India time on the 25th (vercel.json). One plan-and-forecast task per brand for its KAM. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await createMonthlyPlanTasks());
}
