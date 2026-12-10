import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { sendBudgetReminders } from '@/lib/budgets/server';

/** GET /api/cron/budget-reminders: 10:00 India time on the 1st–5th (vercel.json); reminds Anju on the 1st, 3rd and 5th. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await sendBudgetReminders());
}
