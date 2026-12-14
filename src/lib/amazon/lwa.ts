import { AmazonApiError } from './api';
import { REGIONS, type Region } from './regions';

// "Connect Amazon Ads": the Login with Amazon (LwA) code grant with Backbone's approved Ads app. Pure functions and an
// injectable fetch, so each step is unit-tested without talking to Amazon. The client secret is only ever sent to
// Amazon's token URL; it is never logged or returned.

export const DEFAULT_SCOPES = ['advertising::campaign_management', 'profile'];
export const REFRESH_TOKEN_DAYS = 365;
export const WARN_DAYS = 30;
export const STATE_COOKIE = 'amazon-oauth-state';

export interface LwaCredentials { clientId: string; clientSecret: string }

export function lwaCredentials(env: Record<string, string | undefined> = process.env): LwaCredentials | null {
  const clientId = env.AMAZON_ADS_CLIENT_ID?.trim();
  const clientSecret = env.AMAZON_ADS_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function scopesFromEnv(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.AMAZON_ADS_SCOPES?.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  return raw?.length ? raw : DEFAULT_SCOPES;
}

/** Where Amazon sends the admin back to: must be listed under Allowed Return URLs in the LwA security profile. */
export function redirectUriFor(origin: string): string {
  return `${origin.replace(/\/$/, '')}/api/amazon/oauth/callback`;
}

export function buildConsentUrl(c: Pick<LwaCredentials, 'clientId'>, region: Region, redirectUri: string, state: string, scopes = DEFAULT_SCOPES): string {
  const u = new URL(REGIONS[region].consentUrl);
  u.searchParams.set('client_id', c.clientId);
  u.searchParams.set('scope', scopes.join(' '));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

type FetchLike = typeof fetch;

export interface TokenResult { accessToken: string; refreshToken: string | null; expiresAt: Date; scopes: string[] }

function friendly(error: string | undefined, description: string | undefined): string {
  if (error === 'invalid_grant') return 'Amazon says this login has expired or was revoked. Connect Amazon Ads again.';
  if (error === 'invalid_client') return 'Amazon rejected the app credentials. Check AMAZON_ADS_CLIENT_ID and AMAZON_ADS_CLIENT_SECRET in Vercel.';
  if (description && /redirect_uri/i.test(description)) return 'Amazon rejected the return URL. Add the exact Return URL shown in Desk to the Login with Amazon security profile (Web Settings → Allowed Return URLs).';
  return description || error || 'Amazon login request failed.';
}

async function tokenRequest(region: Region, form: Record<string, string>, fetchImpl: FetchLike, now = new Date()): Promise<TokenResult> {
  let res: Response;
  try {
    res = await fetchImpl(REGIONS[region].tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams(form).toString(),
    });
  } catch (e) {
    throw new AmazonApiError(`Could not reach Amazon: ${(e as Error).message}`, 0);
  }
  const json = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!res.ok || json.error || !json.access_token) throw new AmazonApiError(friendly(json.error, json.error_description), res.status);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(now.getTime() + (json.expires_in ?? 3600) * 1000),
    scopes: json.scope ? json.scope.split(/\s+/).filter(Boolean) : [],
  };
}

/** The one-time `code` from the redirect -> an access token and a refresh token. */
export function exchangeCode(c: LwaCredentials, region: Region, redirectUri: string, code: string, fetchImpl: FetchLike = fetch): Promise<TokenResult> {
  return tokenRequest(region, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: c.clientId, client_secret: c.clientSecret }, fetchImpl);
}

/** The stored refresh token -> a fresh 60-minute access token. */
export function refreshAccessToken(c: LwaCredentials, region: Region, refreshToken: string, fetchImpl: FetchLike = fetch, now = new Date()): Promise<TokenResult> {
  return tokenRequest(region, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: c.clientId, client_secret: c.clientSecret }, fetchImpl, now);
}

/** Who gave consent (needs the "profile" scope). Never fatal: returns nulls if Amazon will not say. */
export async function fetchLwaProfile(region: Region, accessToken: string, fetchImpl: FetchLike = fetch): Promise<{ userId: string | null; name: string | null }> {
  try {
    const res = await fetchImpl(REGIONS[region].profileUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return { userId: null, name: null };
    const json = await res.json() as { user_id?: string; name?: string };
    return { userId: json.user_id ?? null, name: json.name ?? null };
  } catch {
    return { userId: null, name: null };
  }
}

// ── Consent expiry ────────────────────────────────────────────────────────────

const DAY = 24 * 60 * 60 * 1000;

export function consentExpiresAt(consentAt: Date): Date {
  return new Date(consentAt.getTime() + REFRESH_TOKEN_DAYS * DAY);
}

export function consentDaysLeft(consentAt: Date, now = new Date()): number {
  return Math.floor((consentExpiresAt(consentAt).getTime() - now.getTime()) / DAY);
}

/** 'ok' | 'warn' (inside the last 30 days: reconnect) | 'expired'. */
export function consentState(consentAt: Date, now = new Date()): 'ok' | 'warn' | 'expired' {
  const left = consentDaysLeft(consentAt, now);
  return left < 0 ? 'expired' : left <= WARN_DAYS ? 'warn' : 'ok';
}

/** The message in the URL after a failed or cancelled consent -> something an admin can act on. */
export function describeOAuthError(params: { error?: string | null; error_description?: string | null }): string | null {
  if (!params.error) return null;
  if (params.error === 'access_denied') return 'You cancelled the Amazon login. Nothing was connected.';
  return params.error_description || 'Amazon could not complete the login.';
}
