import { prisma } from '@/lib/prisma';

// Stops password guessing: too many wrong tries for one email, or from one address, lock further
// attempts for a while. The counters live in the database because serverless functions share no memory.

export const WINDOW_MS = 15 * 60_000;
export const LOCK_MS   = 15 * 60_000;
export const MAX_FAILS_PER_EMAIL = 5;
export const MAX_FAILS_PER_IP    = 25;

export interface Attempt { failures: number; windowStart: Date; lockedUntil: Date | null }

/** Pure: what the counter becomes after one more failure. */
export function afterFailure(prev: Attempt | null, now: Date, max: number): Attempt {
  const fresh = !prev || now.getTime() - prev.windowStart.getTime() > WINDOW_MS;
  const failures = fresh ? 1 : prev!.failures + 1;
  const windowStart = fresh ? now : prev!.windowStart;
  const lockedUntil = failures >= max ? new Date(now.getTime() + LOCK_MS) : (fresh ? null : prev!.lockedUntil);
  return { failures, windowStart, lockedUntil };
}

export const isLocked = (a: Pick<Attempt, 'lockedUntil'> | null, now: Date) => !!a?.lockedUntil && a.lockedUntil.getTime() > now.getTime();

const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;
const ipKey    = (ip: string)    => `ip:${ip}`;

/** First address in X-Forwarded-For (set by Vercel), or null. */
export function clientIp(headers: { get(name: string): string | null } | undefined): string | null {
  const raw = headers?.get('x-forwarded-for') ?? headers?.get('x-real-ip');
  return raw ? raw.split(',')[0].trim() || null : null;
}

/** True if this email or address is currently locked out. Never throws: a database problem must not lock everyone out. */
export async function isBlocked(email: string, ip: string | null, now = new Date()): Promise<boolean> {
  try {
    const keys = [emailKey(email), ...(ip ? [ipKey(ip)] : [])];
    const rows = await prisma.loginAttempt.findMany({ where: { key: { in: keys } } });
    return rows.some((r) => isLocked(r, now));
  } catch (e) {
    console.error('[login] could not read attempt counters', (e as Error).message);
    return false;
  }
}

async function bump(key: string, max: number, now: Date) {
  const prev = await prisma.loginAttempt.findUnique({ where: { key } });
  const next = afterFailure(prev, now, max);
  await prisma.loginAttempt.upsert({ where: { key }, create: { key, ...next }, update: next });
}

export async function recordFailure(email: string, ip: string | null, now = new Date()): Promise<void> {
  try {
    await bump(emailKey(email), MAX_FAILS_PER_EMAIL, now);
    if (ip) await bump(ipKey(ip), MAX_FAILS_PER_IP, now);
  } catch (e) { console.error('[login] could not record a failed attempt', (e as Error).message); }
}

export async function recordSuccess(email: string): Promise<void> {
  try { await prisma.loginAttempt.deleteMany({ where: { key: emailKey(email) } }); } catch { /* not important */ }
}
