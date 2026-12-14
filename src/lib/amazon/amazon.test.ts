import { describe, it, expect, vi } from 'vitest';
import {
  lwaCredentials, scopesFromEnv, redirectUriFor, buildConsentUrl, exchangeCode, refreshAccessToken, fetchLwaProfile,
  consentDaysLeft, consentState, consentExpiresAt, describeOAuthError,
} from './lwa';
import { adsRequest, listProfiles, retryDelayMs, AmazonApiError } from './api';
import { REGIONS, regionForCountry, isRegion } from './regions';
import { profileToFields } from './accounts';
import { accountWhere, canSeeClient } from './access';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const creds = { clientId: 'amzn1.application-oa2-client.x', clientSecret: 'shh' };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

describe('Login with Amazon', () => {
  it('reads credentials only when both are set', () => {
    expect(lwaCredentials({})).toBeNull();
    expect(lwaCredentials({ AMAZON_ADS_CLIENT_ID: 'a' })).toBeNull();
    expect(lwaCredentials({ AMAZON_ADS_CLIENT_ID: ' a ', AMAZON_ADS_CLIENT_SECRET: 'b' })).toEqual({ clientId: 'a', clientSecret: 'b' });
  });

  it('asks for campaign management (+ profile) by default', () => {
    expect(scopesFromEnv({})).toEqual(['advertising::campaign_management', 'profile']);
    expect(scopesFromEnv({ AMAZON_ADS_SCOPES: 'advertising::campaign_management' })).toEqual(['advertising::campaign_management']);
  });

  it('builds the consent URL on the chosen region, without the secret', () => {
    const url = new URL(buildConsentUrl(creds, 'EU', redirectUriFor('https://app.backboneindia.com/'), 'st8'));
    expect(url.origin + url.pathname).toBe('https://eu.account.amazon.com/ap/oa');
    expect(url.searchParams.get('scope')).toBe('advertising::campaign_management profile');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.backboneindia.com/api/amazon/oauth/callback');
    expect(url.searchParams.get('state')).toBe('st8');
    expect(url.toString()).not.toContain('shh');
  });

  it('exchanges the code at the region token URL, form-encoded', async () => {
    const f = vi.fn(async (_u: string | URL | Request, _init?: RequestInit) => json({ access_token: 'Atza|a', refresh_token: 'Atzr|r', expires_in: 3600, scope: 'advertising::campaign_management profile' }));
    const t = await exchangeCode(creds, 'FE', 'https://x/cb', 'CODE', f as unknown as typeof fetch);
    expect(f.mock.calls[0][0]).toBe('https://api.amazon.co.jp/auth/o2/token');
    const body = new URLSearchParams(String(f.mock.calls[0][1]?.body));
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('CODE');
    expect(t.refreshToken).toBe('Atzr|r');
    expect(t.scopes).toContain('profile');
  });

  it('refreshes, and turns invalid_grant into an action for the admin', async () => {
    const now = new Date('2026-12-14T00:00:00Z');
    const ok = vi.fn(async () => json({ access_token: 'Atza|b', expires_in: 3600 }));
    const t = await refreshAccessToken(creds, 'NA', 'Atzr|r', ok as unknown as typeof fetch, now);
    expect(t.expiresAt.toISOString()).toBe('2026-12-14T01:00:00.000Z');
    const bad = vi.fn(async () => json({ error: 'invalid_grant', error_description: 'expired' }, 400));
    await expect(refreshAccessToken(creds, 'NA', 'x', bad as unknown as typeof fetch)).rejects.toThrow(/Connect Amazon Ads again/);
  });

  it('never fails the connect on a missing profile', async () => {
    expect(await fetchLwaProfile('EU', 't', (async () => json({}, 403)) as unknown as typeof fetch)).toEqual({ userId: null, name: null });
    expect(await fetchLwaProfile('EU', 't', (async () => json({ user_id: 'amzn1.account.X', name: 'Vineeth' })) as unknown as typeof fetch)).toEqual({ userId: 'amzn1.account.X', name: 'Vineeth' });
  });

  it('counts the 365-day consent and warns in the last 30 days', () => {
    const consent = new Date('2026-01-01T00:00:00Z');
    expect(consentExpiresAt(consent).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(consentState(consent, new Date('2026-06-01T00:00:00Z'))).toBe('ok');
    expect(consentState(consent, new Date('2026-12-10T00:00:00Z'))).toBe('warn');
    expect(consentDaysLeft(consent, new Date('2026-12-10T00:00:00Z'))).toBe(22);
    expect(consentState(consent, new Date('2027-01-02T00:00:00Z'))).toBe('expired');
  });

  it('describes a cancelled consent', () => {
    expect(describeOAuthError({ error: null })).toBeNull();
    expect(describeOAuthError({ error: 'access_denied' })).toMatch(/cancelled/);
  });
});

describe('Ads API client', () => {
  it('sends the three headers and leaves Scope out for /v2/profiles', async () => {
    const f = vi.fn(async (_u: string | URL | Request, _init?: RequestInit) => json([{ profileId: 123, countryCode: 'IN', currencyCode: 'INR', timezone: 'Asia/Kolkata', accountInfo: { type: 'seller', name: 'Hoi Polloi' } }]));
    const p = await listProfiles(REGIONS.EU.apiHost, 'tok', 'cid', { fetchImpl: f as unknown as typeof fetch });
    expect(p).toHaveLength(1);
    expect(f.mock.calls[0][0]).toBe('https://advertising-api-eu.amazon.com/v2/profiles');
    const h = f.mock.calls[0][1]?.headers as Record<string, string>;
    expect(h.Authorization).toBe('Bearer tok');
    expect(h['Amazon-Advertising-API-ClientId']).toBe('cid');
    expect(h['Amazon-Advertising-API-Scope']).toBeUndefined();
  });

  it('waits and retries on 429, then gives up with a clear error', async () => {
    const sleep = vi.fn(async () => {});
    let n = 0;
    const f = vi.fn(async () => (++n < 3 ? json({}, 429, { 'retry-after': '2' }) : json({ ok: true })));
    const r = await adsRequest({ host: 'h', path: '/p', accessToken: 't', clientId: 'c', profileId: '1' }, { fetchImpl: f as unknown as typeof fetch, sleep });
    expect(r.data).toEqual({ ok: true });
    expect(sleep).toHaveBeenCalledWith(2000);
    const always = vi.fn(async () => json({}, 429));
    await expect(adsRequest({ host: 'h', path: '/p', accessToken: 't', clientId: 'c' }, { fetchImpl: always as unknown as typeof fetch, sleep, retries: 1 })).rejects.toThrow(/throttling/);
  });

  it('marks 401 as a read-only / auth error', async () => {
    const f = vi.fn(async () => json({ code: 'UNAUTHORIZED', details: 'no' }, 401));
    const e = await adsRequest({ host: 'h', path: '/sp/campaigns', accessToken: 't', clientId: 'c', profileId: '1', method: 'PUT', body: {} }, { fetchImpl: f as unknown as typeof fetch }).catch((x) => x);
    expect(e).toBeInstanceOf(AmazonApiError);
    expect(e.isAuthError).toBe(true);
  });

  it('caps the back-off', () => {
    expect(retryDelayMs(null, 0)).toBe(1000);
    expect(retryDelayMs(null, 10)).toBe(20000);
    expect(retryDelayMs('999', 0)).toBe(20000);
  });
});

describe('regions and profiles', () => {
  it('maps countries to regions', () => {
    expect(regionForCountry('in')).toBe('EU');
    expect(regionForCountry('AE')).toBe('EU');
    expect(regionForCountry('US')).toBe('NA');
    expect(regionForCountry('JP')).toBe('FE');
    expect(regionForCountry('XX')).toBeNull();
    expect(isRegion('EU')).toBe(true);
    expect(isRegion('APAC')).toBe(false);
  });

  it('turns a profile into account fields', () => {
    const f = profileToFields({ profileId: 987654321, countryCode: 'ae', currencyCode: 'AED', timezone: 'Asia/Dubai', accountInfo: { type: 'vendor', id: 'ENTITY1', marketplaceStringId: 'A2VIGQ35RCS4UG' } }, 'EU', REGIONS.EU.apiHost);
    expect(f).toMatchObject({ profileId: '987654321', countryCode: 'AE', currency: 'AED', accountType: 'vendor', name: 'AE 987654321', marketplaceId: 'A2VIGQ35RCS4UG', region: 'EU' });
  });
});

describe('who sees which accounts', () => {
  it('lets KAMs see only their clients, and nobody an unlinked account', () => {
    const kam = { all: false as const, clientIds: ['c1'] };
    expect(canSeeClient(kam, 'c1')).toBe(true);
    expect(canSeeClient(kam, 'c2')).toBe(false);
    expect(canSeeClient({ all: true }, null)).toBe(false);
    expect(accountWhere(kam)).toEqual({ isEnabled: true, clientId: { in: ['c1'] } });
    expect(accountWhere({ all: true })).toEqual({ isEnabled: true, clientId: { not: null } });
    expect(accountWhere(kam, { includeAll: true })).toEqual({});
  });
});
