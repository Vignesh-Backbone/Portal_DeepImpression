import { NextRequest } from 'next/server';
import { createAuditLog } from '@/lib/audit';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { spCredentials } from '@/lib/amazon/sp/config';
import { saveSellerConnection } from '@/lib/amazon/sp/connection';
import { exchangeSpCode, isSellingPartnerId, readState, SP_OAUTH_PATH, SP_STATE_COOKIE, spRedirectUri } from '@/lib/amazon/sp/oauth';
import { resultPage } from '@/lib/amazon/sp/resultPage';

// ── GET - where Amazon sends the brand back after it authorises Backbone's app (public) ──
// Amazon adds state, selling_partner_id and spapi_oauth_code (valid 5 minutes). The state must be one we signed, still
// in time, and match the cookie set at the start, so a consent can never be attached to a client it was not made for.

export async function GET(req: NextRequest) {
  const done = (ok: boolean, title: string, message: string, status = 200) => {
    const res = resultPage(ok, title, message, status);
    res.cookies.set({ name: SP_STATE_COOKIE, value: '', path: SP_OAUTH_PATH, maxAge: 0 });
    return res;
  };

  const sp = req.nextUrl.searchParams;
  const state = readState(sp.get('state'), req.cookies.get(SP_STATE_COOKIE)?.value);
  const code = sp.get('spapi_oauth_code');
  const sellingPartnerId = sp.get('selling_partner_id')?.trim();
  if (!state) return done(false, 'This link has expired', 'The authorisation took too long or did not start from Backbone\'s link. Please open the link from Backbone again.', 400);
  // A seller id is plain letters and digits; a vendor comes back as a group id with dots (amzn1.vg.1234567).
  if (!code || !sellingPartnerId || !isSellingPartnerId(sellingPartnerId)) {
    // Never log the code itself: only which part was missing, so a failed attempt can be explained.
    console.error('amazon-sp callback not confirmed', JSON.stringify({ kind: state.t, country: state.k, hasCode: !!code, partnerId: sellingPartnerId ? sellingPartnerId.slice(0, 80) : null, params: [...sp.keys()] }));
    return done(false, 'Not authorised', 'Amazon did not confirm the authorisation. Nothing was connected. You can open the link from Backbone again.', 400);
  }

  const app = spCredentials();
  if (!app) return done(false, 'Not ready yet', 'Backbone has not finished setting up its Amazon connection. Please tell your Backbone contact.', 503);

  try {
    const t = await exchangeSpCode(app, spRedirectUri(siteOrigin(req)), code);
    if (!t.refreshToken) return done(false, 'Something went wrong', 'Amazon did not complete the authorisation. Please open the link from Backbone again.', 502);
    const saved = await saveSellerConnection({
      sellingPartnerId, country: state.k, kind: state.t, clientId: state.c, invitedById: state.u,
      refreshToken: t.refreshToken, accessToken: t.accessToken, accessExpiresAt: t.expiresAt,
    });
    if (state.u) await createAuditLog(state.u, saved.isNew ? 'AMAZON_SELLER_CONNECTED' : 'AMAZON_SELLER_RECONNECTED', saved.id, 'AmazonSellerConnection', { [state.t]: { before: null, after: `${sellingPartnerId} (${state.k})` } });
    return done(true, 'Connected', `Thank you. Your Amazon ${state.t} account is now connected to Backbone. You can close this page.`);
  } catch (e) {
    console.error('amazon-sp callback', (e as Error).message);
    return done(false, 'Something went wrong', 'We could not finish connecting your account. Please open the link from Backbone again, or tell your Backbone contact.', 502);
  }
}
