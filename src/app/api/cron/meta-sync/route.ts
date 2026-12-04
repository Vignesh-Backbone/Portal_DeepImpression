import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { getGraph, isMetaConfigured, refreshConnectionIfNeeded } from '@/lib/meta/connection';
import { syncEnabledAccounts } from '@/lib/meta/sync';
import { todayKey } from '@/lib/meta/scope';

export const maxDuration = 60;

/**
 * GET /api/cron/meta-sync - the daily refresh of every enabled ad account (last 7 days, or 30 for a
 * brand-new account). Vercel Cron calls it with `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  // Renew the connected Meta login first if it is close to expiring, so it never lapses unnoticed.
  const renewal = await refreshConnectionIfNeeded();
  if (!(await isMetaConfigured())) return NextResponse.json({ skipped: 'Meta is not connected', renewal });

  try {
    return NextResponse.json({ ...(await syncEnabledAccounts(await getGraph(), { today: todayKey() })), renewal });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
