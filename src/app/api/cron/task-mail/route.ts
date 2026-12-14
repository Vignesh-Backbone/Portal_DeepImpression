import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { scanTaskMail } from '@/lib/taskMailSync';
import { loadCaseMail } from '@/lib/google/gmail';

export const maxDuration = 60;

/**
 * GET /api/cron/task-mail: four times a day, 11:30 AM, 2:30 PM, 5:30 PM and 8:30 PM India time (vercel.json; the Hobby plan allows each job once a day, hence four entries). Reads the last 2 days of mails
 * copied to info@ that it has not read yet and moves the sender's own open tasks forward where a mail shows the work
 * happened. Does nothing until the info@ mailbox is connected (Cases page).
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  if (!(await loadCaseMail()).refreshToken) return NextResponse.json({ skipped: 'mailbox not connected' });
  try { return NextResponse.json(await scanTaskMail(2, 50_000)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
