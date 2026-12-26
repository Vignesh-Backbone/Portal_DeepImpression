import { NextRequest, NextResponse } from 'next/server';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { DEFAULT_COUNTRY, isAmazonUrl, marketplaceFor, spCredentials } from '@/lib/amazon/sp/config';
import { buildAmazonCallbackUrl, buildSpConsentUrl, makeState, readInvite, SP_OAUTH_PATH, SP_STATE_COOKIE, spRedirectUri, STATE_MINUTES } from '@/lib/amazon/sp/oauth';
import { resultPage } from '@/lib/amazon/sp/resultPage';

// ── GET - the start of "authorise Backbone on Amazon" (public: the brand has no Desk login) ──
// Two ways in:
//   ?t=<invite>            the link an admin sent to a client: goes to that store's Seller Central consent page.
//   ?amazon_callback_uri=… the seller clicked Authorise inside Amazon (this address is the app's "OAuth Login URI"):
//                          goes straight back to Amazon, and an admin links the seller to a client afterwards.
// Either way a signed, 15-minute state is made and its random part is remembered in a cookie for the way back.

export async function GET(req: NextRequest) {
  const origin = siteOrigin(req);
  const app = spCredentials();
  if (!app) return resultPage(false, 'Not ready yet', 'Backbone has not finished setting up its Amazon connection. Please tell your Backbone contact.', 503);

  const sp = req.nextUrl.searchParams;
  const amazonCallback = sp.get('amazon_callback_uri');
  let target: string;
  let nonce: string;

  try {
    if (amazonCallback) {
      const amazonState = sp.get('amazon_state');
      if (!amazonState || !isAmazonUrl(amazonCallback)) return resultPage(false, 'This link is not valid', 'Please start again from the link Backbone sent you.', 400);
      const kind = /vendorcentral/i.test(new URL(amazonCallback).hostname) ? 'vendor' : 'seller';
      const made = makeState({ clientId: null, country: marketplaceFor(sp.get('country'))?.country ?? DEFAULT_COUNTRY, kind, invitedById: null });
      nonce = made.nonce;
      target = buildAmazonCallbackUrl(amazonCallback, amazonState, made.state, spRedirectUri(origin), app.draft || sp.get('version') === 'beta');
    } else {
      const invite = readInvite(sp.get('t'));
      const marketplace = marketplaceFor(invite?.k);
      if (!invite || !marketplace) return resultPage(false, 'This link has expired', 'Please ask your Backbone contact for a new link. Links work for 7 days.', 400);
      const made = makeState({ clientId: invite.c, country: marketplace.country, kind: invite.t, invitedById: invite.u });
      nonce = made.nonce;
      target = buildSpConsentUrl(app, marketplace, made.state, invite.t);
    }
  } catch (e) {
    console.error('amazon-sp start', (e as Error).message);
    return resultPage(false, 'Something went wrong', 'Please try the link again in a minute.', 500);
  }

  const res = NextResponse.redirect(target);
  res.cookies.set({
    name: SP_STATE_COOKIE, value: nonce,
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: SP_OAUTH_PATH, maxAge: STATE_MINUTES * 60,
  });
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}
