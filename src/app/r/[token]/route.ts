import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { siteUrl } from '@/lib/env';
import { afterFailure, clientIp, isLocked } from '@/lib/loginThrottle';
import { reportSecret, viewPath } from '@/lib/clientReports/server';
import { passwordForm, unavailable } from '@/lib/clientReports/pages';
import {
  ACCESS_HOURS, MAX_WRONG_PER_REPORT, MAX_WRONG_PER_VISITOR, PRIVATE_HEADERS, TOKEN_RE, accessCookieName, accessOk, hashToken, linkState, signAccess,
} from '@/lib/clientReports/rules';

export const dynamic = 'force-dynamic';

// The brand's private link: /r/<token>. No Desk sign-in is involved. It checks the link is alive, asks for the password
// when there is one, and then sends the browser on to the dashboard itself, which is served locked down from /r/<token>/v/...

type Report = NonNullable<Awaited<ReturnType<typeof find>>>;

async function find(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const r = await prisma.clientReport.findUnique({ where: { tokenHash: hashToken(token) } });
  return r && linkState(r) === 'LIVE' ? r : null;
}

const cookieFor = (r: Report) => `${accessCookieName(r.id)}=${signAccess(r, reportSecret())}; Path=/r; HttpOnly; SameSite=Lax; Max-Age=${ACCESS_HOURS * 3600}${siteUrl().startsWith('https') ? '; Secure' : ''}`;

const keys = (r: Report, ip: string | null) => [{ key: `report:${r.id}:${ip ?? 'unknown'}`, max: MAX_WRONG_PER_VISITOR }, { key: `report:${r.id}`, max: MAX_WRONG_PER_REPORT }];

async function locked(r: Report, ip: string | null): Promise<boolean> {
  const rows = await prisma.loginAttempt.findMany({ where: { key: { in: keys(r, ip).map((k) => k.key) } } });
  return rows.some((row) => isLocked(row, new Date()));
}

async function wrong(r: Report, ip: string | null) {
  for (const k of keys(r, ip)) {
    const next = afterFailure(await prisma.loginAttempt.findUnique({ where: { key: k.key } }), new Date(), k.max);
    await prisma.loginAttempt.upsert({ where: { key: k.key }, create: { key: k.key, ...next }, update: next });
  }
}

async function letIn(r: Report, token: string, setCookie: boolean) {
  await prisma.clientReport.update({ where: { id: r.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date() } });
  const headers = new Headers({ ...PRIVATE_HEADERS, Location: viewPath(token, r.currentVersionId!, false) });
  if (setCookie) headers.append('Set-Cookie', cookieFor(r));
  return new Response(null, { status: 303, headers });
}

export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const r = await find(token);
  if (!r) return unavailable();
  const has = accessOk(req.cookies.get(accessCookieName(r.id))?.value, r, reportSecret());
  if (r.passwordHash && !has) return passwordForm(`/r/${token}`, null, 200);
  return letIn(r, token, !has);
}

export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const r = await find(token);
  if (!r) return unavailable();
  if (!r.passwordHash) return letIn(r, token, true);
  const ip = clientIp(req.headers);
  if (await locked(r, ip)) return passwordForm(`/r/${token}`, 'Too many wrong passwords. Please wait 15 minutes and try again.', 429);
  const form = await req.formData().catch(() => null);
  const given = String(form?.get('password') ?? '').trim().slice(0, 100);
  if (!given || !(await bcrypt.compare(given, r.passwordHash))) {
    await wrong(r, ip);
    return passwordForm(`/r/${token}`, 'That password is not right.', 401);
  }
  await prisma.loginAttempt.deleteMany({ where: { key: `report:${r.id}:${ip ?? 'unknown'}` } });
  return letIn(r, token, true);
}
