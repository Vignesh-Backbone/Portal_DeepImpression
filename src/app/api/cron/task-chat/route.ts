import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { scanTalk } from '@/lib/taskTalkSync';

export const maxDuration = 60;

/**
 * GET /api/cron/task-chat: five times a day (vercel.json): 10:00 IST, so the morning's messages are tasks as the day
 * begins, then half an hour after each mail scan. Reads the WhatsApp
 * brand-group messages n8n logs in the Mail Log sheet, and Desk chat, since the last run, and moves tasks forward
 * or makes new ones where the conversation shows it (rules in taskTalk.ts).
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try { return NextResponse.json(await scanTalk(45_000)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
