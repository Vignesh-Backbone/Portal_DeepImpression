import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { randomState } from '@/lib/meta/crypto';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { buildConsentUrl, lwaCredentials, redirectUriFor, scopesFromEnv, STATE_COOKIE } from '@/lib/amazon/lwa';
import { isRegion } from '@/lib/amazon/regions';


// ── GET ?region=NA|EU|FE - send the admin to Amazon's consent page (admin) ─────
// A random `state` is remembered in a short-lived cookie (with the admin and the region) and checked on the way back.

export async function GET(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const origin = siteOrigin(req);

  const app = lwaCredentials();
  if (!app) return NextResponse.redirect(new URL('/amazon-ads/accounts?amazon_error=' + encodeURIComponent('Add AMAZON_ADS_CLIENT_ID and AMAZON_ADS_CLIENT_SECRET in Vercel first, then try again.'), origin));

  const r = req.nextUrl.searchParams.get('region');
  const region = isRegion(r) ? r : 'EU';
  const state = randomState();
  const res = NextResponse.redirect(buildConsentUrl(app, region, redirectUriFor(origin), state, scopesFromEnv()));
  res.cookies.set({
    name: STATE_COOKIE, value: `${state}.${user.id}.${region}`,
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/api/amazon/oauth', maxAge: 10 * 60,
  });
  return res;
}
