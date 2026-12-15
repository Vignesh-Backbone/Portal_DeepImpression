import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { pullAllFathom } from '@/lib/fathomSync';

export const maxDuration = 60;

/** GET /api/cron/fathom: four times a day (vercel.json). Brings every connected member's Fathom meetings into Meetings (MOM). */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try { return NextResponse.json(await pullAllFathom(35_000)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
