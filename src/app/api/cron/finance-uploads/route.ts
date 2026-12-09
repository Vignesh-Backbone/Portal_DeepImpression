import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { sendUploadReminders } from '@/lib/finance/pnl/uploadersDb';

/**
 * GET /api/cron/finance-uploads
 *
 * Every Monday at 10:00 India time (vercel.json): reminds the people ticked for a weekly finance upload
 * (Tally Day Book, bank statements) to upload it. Does nothing on other days, and never reminds the same
 * person twice in a day. Same auth as the other cron routes.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await sendUploadReminders());
}
