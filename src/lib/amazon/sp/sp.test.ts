import { describe, it, expect, vi } from 'vitest';
import { isAmazonUrl, marketplaceFor, missingSpEnv, spCredentials, SP_TOKEN_URL } from './config';
import {
  authDaysLeft, authState, buildAmazonCallbackUrl, buildSpConsentUrl, exchangeSpCode, inviteUrl, makeInvite, makeState,
  isSellingPartnerId, readInvite, readState, refreshSpToken, spLoginUri, spRedirectUri,
} from './oauth';

const SECRET = 'test-secret';
const env = { AMAZON_SP_APP_ID: 'amzn1.sp.solution.x', AMAZON_SP_CLIENT_ID: 'amzn1.application-oa2-client.x', AMAZON_SP_CLIENT_SECRET: 'shh' };
const app = spCredentials(env)!;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const now = new Date('2026-12-26T06:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

describe('seller app settings', () => {
  it('needs the app id and both keys', () => {
    expect(spCredentials({})).toBeNull();
    expect(spCredentials({ ...env, AMAZON_SP_APP_ID: ' ' })).toBeNull();
    expect(missingSpEnv({ AMAZON_SP_CLIENT_ID: 'a' })).toEqual(['AMAZON_SP_APP_ID', 'AMAZON_SP_CLIENT_SECRET']);
    expect(app.draft).toBe(false);
    expect(spCredentials({ ...env, AMAZON_SP_DRAFT: '1' })!.draft).toBe(true);
  });

  it('knows India and refuses unknown stores', () => {
    expect(marketplaceFor('in')).toMatchObject({ sellerCentral: 'https://sellercentral.amazon.in', marketplaceId: 'A21TJRUUN4KGV', region: 'EU' });
    expect(marketplaceFor('ZZ')).toBeNull();
    expect(marketplaceFor(null)).toBeNull();
  });

  it('only sends a seller back to Amazon itself', () => {
    expect(isAmazonUrl('https://sellercentral.amazon.in/apps/authorize/confirm/abc')).toBe(true);
    expect(isAmazonUrl('https://amazon.com/apps/authorize/confirm/abc')).toBe(true);
    expect(isAmazonUrl('https://www.vendorcentral.in/apps/authorize/confirm/abc')).toBe(true);
    expect(isAmazonUrl('https://vendorcentral.amazon.me/apps/authorize/confirm/abc')).toBe(true);
    expect(isAmazonUrl('https://vendorcentral.in.evil.example/x')).toBe(false);
    expect(isAmazonUrl('http://sellercentral.amazon.in/x')).toBe(false);
    expect(isAmazonUrl('https://amazon.in.evil.example/x')).toBe(false);
    expect(isAmazonUrl('https://notamazon.in/x')).toBe(false);
    expect(isAmazonUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('invite links', () => {
  it('round-trips and names the client, store and admin', () => {
    const t = makeInvite({ clientId: 'c1', country: 'IN', invitedById: 'u1' }, now, SECRET);
    expect(readInvite(t, now, SECRET)).toMatchObject({ c: 'c1', k: 'IN', t: 'seller', u: 'u1' });
    expect(readInvite(makeInvite({ clientId: 'c1', country: 'IN', kind: 'vendor', invitedById: 'u1' }, now, SECRET), now, SECRET)?.t).toBe('vendor');
    expect(inviteUrl('https://app.backboneindia.com/', t)).toBe(`https://app.backboneindia.com/api/amazon/sp/oauth/start?t=${encodeURIComponent(t)}`);
  });

  it('dies after 7 days, and when tampered with or signed with another key', () => {
    const t = makeInvite({ clientId: 'c1', country: 'IN', invitedById: 'u1' }, now, SECRET);
    expect(readInvite(t, later(8 * 86_400_000), SECRET)).toBeNull();
    expect(readInvite(t, now, 'other')).toBeNull();
    const [body, mac] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), c: 'c2' })).toString('base64url');
    expect(readInvite(`${forged}.${mac}`, now, SECRET)).toBeNull();
    expect(readInvite('', now, SECRET)).toBeNull();
    expect(readInvite(null, now, SECRET)).toBeNull();
  });

  it('is not accepted as a state, nor a state as an invite', () => {
    const invite = makeInvite({ clientId: 'c1', country: 'IN', invitedById: 'u1' }, now, SECRET);
    const { state, nonce } = makeState({ clientId: 'c1', country: 'IN', invitedById: 'u1' }, now, SECRET);
    expect(readState(invite, nonce, now, SECRET)).toBeNull();
    expect(readInvite(state, now, SECRET)).toBeNull();
  });
});

describe('state', () => {
  it('needs the matching cookie and 15 minutes', () => {
    const { state, nonce } = makeState({ clientId: 'c1', country: 'IN', invitedById: 'u1' }, now, SECRET);
    expect(readState(state, nonce, now, SECRET)).toMatchObject({ c: 'c1', k: 'IN', u: 'u1' });
    expect(readState(state, 'someone-else', now, SECRET)).toBeNull();
    expect(readState(state, undefined, now, SECRET)).toBeNull();
    expect(readState(state, nonce, later(16 * 60_000), SECRET)).toBeNull();
    expect(readState(state, nonce, now, 'other')).toBeNull();
  });

  it('can carry no client (started from Amazon)', () => {
    const { state, nonce } = makeState({ clientId: null, country: 'IN', invitedById: null }, now, SECRET);
    expect(readState(state, nonce, now, SECRET)).toMatchObject({ c: null, u: null });
  });
});

describe('addresses', () => {
  it('builds the two addresses the Amazon app needs', () => {
    expect(spLoginUri('https://app.backboneindia.com')).toBe('https://app.backboneindia.com/api/amazon/sp/oauth/start');
    expect(spRedirectUri('https://app.backboneindia.com/')).toBe('https://app.backboneindia.com/api/amazon/sp/oauth/callback');
  });

  it('sends the brand to its own Seller Central, with version=beta only for a draft app', () => {
    const u = new URL(buildSpConsentUrl(app, marketplaceFor('IN')!, 'st'));
    expect(u.origin + u.pathname).toBe('https://sellercentral.amazon.in/apps/authorize/consent');
    expect(u.searchParams.get('application_id')).toBe('amzn1.sp.solution.x');
    expect(u.searchParams.get('state')).toBe('st');
    expect(u.searchParams.has('version')).toBe(false);
    expect(new URL(buildSpConsentUrl({ ...app, draft: true }, marketplaceFor('AE')!, 'st')).searchParams.get('version')).toBe('beta');
    const v = new URL(buildSpConsentUrl(app, marketplaceFor('IN')!, 'st', 'vendor'));
    expect(v.origin + v.pathname).toBe('https://www.vendorcentral.in/apps/authorize/consent');
  });

  it('answers an Amazon-started authorisation with amazon_state, state and redirect_uri', () => {
    const u = new URL(buildAmazonCallbackUrl('https://sellercentral.amazon.in/apps/authorize/confirm/abc', 'az', 'st', 'https://app.backboneindia.com/api/amazon/sp/oauth/callback', false));
    expect(Object.fromEntries(u.searchParams)).toEqual({ redirect_uri: 'https://app.backboneindia.com/api/amazon/sp/oauth/callback', amazon_state: 'az', state: 'st' });
  });
});

describe('tokens', () => {
  it('swaps the code for tokens at Amazon\'s token address', async () => {
    const f = vi.fn(async () => json({ access_token: 'Atza|a', refresh_token: 'Atzr|r', expires_in: 3600 }));
    const t = await exchangeSpCode(app, 'https://x/cb', 'CODE', f as unknown as typeof fetch, now);
    expect(t).toEqual({ accessToken: 'Atza|a', refreshToken: 'Atzr|r', expiresAt: later(3_600_000) });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SP_TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(init.body as string))).toEqual({ grant_type: 'authorization_code', code: 'CODE', redirect_uri: 'https://x/cb', client_id: app.clientId, client_secret: 'shh' });
  });

  it('refreshes, and explains a withdrawn authorisation without leaking the secret', async () => {
    const ok = vi.fn(async () => json({ access_token: 'Atza|b', expires_in: 3600 }));
    expect((await refreshSpToken(app, 'Atzr|r', ok as unknown as typeof fetch, now)).refreshToken).toBeNull();
    const bad = vi.fn(async () => json({ error: 'invalid_grant' }, 400));
    await expect(refreshSpToken(app, 'Atzr|r', bad as unknown as typeof fetch, now)).rejects.toThrow(/authorise Backbone again/);
    const down = vi.fn(async () => { throw new Error('ENOTFOUND'); });
    await expect(refreshSpToken(app, 'Atzr|r', down as unknown as typeof fetch, now)).rejects.toThrow(/Could not reach Amazon/);
    await expect(refreshSpToken(app, 'Atzr|r', bad as unknown as typeof fetch, now)).rejects.not.toThrow(/shh/);
  });
});

describe('yearly re-authorisation', () => {
  it('warns in the last 30 days and expires after 365', () => {
    expect(authState(now, now)).toBe('ok');
    expect(authDaysLeft(now, later(340 * 86_400_000))).toBe(25);
    expect(authState(now, later(340 * 86_400_000))).toBe('warn');
    expect(authState(now, later(366 * 86_400_000))).toBe('expired');
  });
});

describe('the account id Amazon sends back', () => {
  it('accepts a seller token and a vendor group id, and nothing odd', () => {
    expect(isSellingPartnerId('A1B2C3D4E5F6G7')).toBe(true);
    expect(isSellingPartnerId('amzn1.vg.1234567')).toBe(true);
    expect(isSellingPartnerId('')).toBe(false);
    expect(isSellingPartnerId(null)).toBe(false);
    expect(isSellingPartnerId('abc')).toBe(false);
    expect(isSellingPartnerId('a b c d e f')).toBe(false);
    expect(isSellingPartnerId('<script>alert(1)</script>')).toBe(false);
    expect(isSellingPartnerId('x'.repeat(81))).toBe(false);
  });
});
