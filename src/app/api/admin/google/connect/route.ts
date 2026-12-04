import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { authUrl, oauthClient } from '@/lib/google/driveOAuth';

const STATE_COOKIE = 'di-drive-state';

/** Admin only: sends the browser to Google to approve "the portal may keep its own files in my Drive". */
export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const client = oauthClient();
  if (!client) return NextResponse.redirect(new URL(`/settings?tab=integrations&driveError=${encodeURIComponent('Add GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in Vercel first, then redeploy.')}`, req.nextUrl.origin));

  const state = randomBytes(24).toString('base64url');
  const res = NextResponse.redirect(authUrl(client, `${req.nextUrl.origin}/api/admin/google/callback`, state));
  res.cookies.set({ name: STATE_COOKIE, value: state, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/admin/google', maxAge: 600 });
  return res;
}
