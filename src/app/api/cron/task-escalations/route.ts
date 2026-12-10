import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { runTaskEscalations } from '@/lib/taskEscalationServer';

/** GET /api/cron/task-escalations: 10:00 and 22:00 India time (vercel.json). Overdue → Arun; no response in 12 h → Vineeth. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await runTaskEscalations());
}
