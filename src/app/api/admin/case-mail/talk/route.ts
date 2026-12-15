import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { scanTalk } from '@/lib/taskTalkSync';

export const maxDuration = 60;

/**
 * POST /api/admin/case-mail/talk?hours=24: reads WhatsApp group messages and Desk chat from the last `hours` (1–72)
 * now, instead of waiting for the scheduled run, and lets them move and make tasks. Admins only.
 */
export async function POST(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const raw = Number(req.nextUrl.searchParams.get('hours'));
  const hours = raw ? Math.min(72, Math.max(1, raw)) : undefined;
  try { return NextResponse.json({ data: await scanTalk(50_000, hours ? { sinceHours: hours } : {}) }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
