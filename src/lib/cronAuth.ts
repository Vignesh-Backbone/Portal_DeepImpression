import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

/**
 * Guards the scheduled-job routes. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; a person
 * testing by hand can send the same value in an `x-cron-secret` header.
 *
 * It FAILS CLOSED: if CRON_SECRET is not set at all, nobody gets in (the old code let everyone in).
 * The secret is no longer accepted in the URL, because URLs end up in logs.
 */
export function cronUnauthorized(req: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'Scheduled jobs are disabled: CRON_SECRET is not set.' }, { status: 503 });

  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? req.headers.get('x-cron-secret') ?? '';
  // SCHEDULER_SECRET: a second key used only by the on-time external scheduler, so it can be changed on its own
  const sched = process.env.SCHEDULER_SECRET;
  const accepted = sched && sched.length >= 16 ? [secret, sched] : [secret];
  const ok = accepted.some((s) => {
    const a = Buffer.from(given), b = Buffer.from(s);
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (!ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return null;
}
