import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { scanCaseMail } from '@/lib/caseMailSync';
import { loadCaseMail } from '@/lib/google/gmail';

export const maxDuration = 60;

/**
 * GET /api/cron/case-mail: every evening at 21:00 India time (vercel.json), after the work summaries go out. Reads the
 * last 2 days of mails copied to info@ and logs or updates the case IDs in them. Does nothing until the mailbox is connected.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  if (!(await loadCaseMail()).refreshToken) return NextResponse.json({ skipped: 'mailbox not connected' });
  try { return NextResponse.json(await scanCaseMail(2, null, 50_000)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
