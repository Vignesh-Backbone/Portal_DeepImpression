import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { gmailAuthUrl, gmailClient } from '@/lib/google/gmail';

const STATE_COOKIE = 'di-casemail-state';

/** Sends an admin to Google to let the portal read the case mailbox (read-only). Sign in as info@backboneindia.com. */
export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const client = gmailClient();
  if (!client) return NextResponse.redirect(new URL(`/cases?mailError=${encodeURIComponent('Google sign-in is not set up on the server yet.')}`, req.nextUrl.origin));
  const state = randomBytes(24).toString('base64url');
  const res = NextResponse.redirect(gmailAuthUrl(client, `${req.nextUrl.origin}/api/admin/case-mail/callback`, state));
  res.cookies.set({ name: STATE_COOKIE, value: state, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/admin/case-mail', maxAge: 600 });
  return res;
}
