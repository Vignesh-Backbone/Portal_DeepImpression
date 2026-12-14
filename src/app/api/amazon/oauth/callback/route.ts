import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { safeEqual } from '@/lib/meta/crypto';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { saveConnection } from '@/lib/amazon/connection';
import { describeOAuthError, exchangeCode, fetchLwaProfile, lwaCredentials, redirectUriFor, STATE_COOKIE } from '@/lib/amazon/lwa';
import { isRegion } from '@/lib/amazon/regions';

// ── GET - where Amazon sends the admin back after consent (admin) ─────────────

export async function GET(req: NextRequest) {
  const origin = siteOrigin(req);
  const back = (params: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/amazon-ads/accounts?${new URLSearchParams(params)}`, origin));
    res.cookies.set({ name: STATE_COOKIE, value: '', path: '/api/amazon/oauth', maxAge: 0 });
    return res;
  };

  const { user, error } = await requireAdmin();
  if (error) return back({ amazon_error: 'Please sign in to Desk as an admin and try again.' });

  const sp = req.nextUrl.searchParams;
  const denied = describeOAuthError({ error: sp.get('error'), error_description: sp.get('error_description') });
  if (denied) return back({ amazon_error: denied });

  const [expectedState, adminId, region] = (req.cookies.get(STATE_COOKIE)?.value ?? '').split('.');
  const state = sp.get('state') ?? '';
  const code = sp.get('code');
  if (!code || !expectedState || !state || !safeEqual(state, expectedState) || adminId !== user.id || !isRegion(region)) {
    return back({ amazon_error: 'That login link has expired or did not start here. Click Connect Amazon Ads again.' });
  }

  const app = lwaCredentials();
  if (!app) return back({ amazon_error: 'AMAZON_ADS_CLIENT_ID / AMAZON_ADS_CLIENT_SECRET are missing in Vercel.' });

  try {
    const t = await exchangeCode(app, region, redirectUriFor(origin), code);
    if (!t.refreshToken) return back({ amazon_error: 'Amazon did not return a refresh token. Please try again.' });
    const who = await fetchLwaProfile(region, t.accessToken);
    await saveConnection({
      region, refreshToken: t.refreshToken, accessToken: t.accessToken, accessExpiresAt: t.expiresAt, scopes: t.scopes,
      lwaUserId: who.userId, lwaUserName: who.name, connectedById: user.id,
    });
    await createAuditLog(user.id, 'AMAZON_ADS_CONNECTED', who.userId ?? 'amazon', 'AmazonConnection', { login: { before: null, after: who.name ?? who.userId ?? 'unknown' } });
    return back({ amazon_connected: '1' });
  } catch (e) {
    return back({ amazon_error: (e as Error).message });
  }
}
