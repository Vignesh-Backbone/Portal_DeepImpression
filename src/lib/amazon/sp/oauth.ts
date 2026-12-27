import { createHmac, randomBytes } from 'crypto';
import { safeEqual } from '@/lib/meta/crypto';
import { AmazonApiError } from '../api';
import { isSpKind, marketplaceFor, SP_TOKEN_URL, type SpCredentials, type SpKind, type SpMarketplace } from './config';

// "Connect Seller Central": Amazon's website authorisation workflow for a public SP-API app.
//   1. An admin makes an invite link for a client and sends it to the brand (the brand has no Desk login).
//   2. The brand opens it, signed in to its own Seller Central, and Amazon asks it to authorise Backbone's app.
//   3. Amazon sends the brand back to Desk with a one-time code, which Desk swaps for a refresh token.
// Invite and state values are signed with a key made from AUTH_SECRET, so nobody can point a consent at another client.
// Pure functions and an injectable fetch: every step is unit-tested without talking to Amazon.

export const SP_STATE_COOKIE = 'amazon-sp-state';
export const SP_OAUTH_PATH = '/api/amazon/sp/oauth';
export const INVITE_DAYS = 7;
export const STATE_MINUTES = 15;
/** Amazon asks sellers to authorise again every year. */
export const AUTH_DAYS = 365;
export const AUTH_WARN_DAYS = 30;

const secret = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;

function sign(body: string, appSecret: string | undefined): string {
  if (!appSecret) throw new Error('AUTH_SECRET is not set, so Amazon seller links cannot be signed.');
  return createHmac('sha256', `amazon-sp:${appSecret}`).update(body).digest('base64url');
}

function pack(payload: object, appSecret: string | undefined): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${sign(body, appSecret)}`;
}

function unpack<T>(token: string | null | undefined, appSecret: string | undefined): T | null {
  const [body, mac, extra] = (token ?? '').split('.');
  if (!body || !mac || extra !== undefined) return null;
  try {
    if (!safeEqual(mac, sign(body, appSecret))) return null;
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

// ── Invite: the link an admin sends to the brand ──────────────────────────────

/** t = seller (Seller Central) or vendor (Vendor Central). */
export interface Invite { p: 'invite'; c: string; k: string; t: SpKind; u: string; e: number }

export function makeInvite(input: { clientId: string; country: string; kind?: SpKind; invitedById: string }, now = new Date(), appSecret = secret()): string {
  return pack({ p: 'invite', c: input.clientId, k: input.country, t: input.kind ?? 'seller', u: input.invitedById, e: now.getTime() + INVITE_DAYS * 86_400_000 } satisfies Invite, appSecret);
}

export function readInvite(token: string | null | undefined, now = new Date(), appSecret = secret()): Invite | null {
  const v = unpack<Invite>(token, appSecret);
  return v && v.p === 'invite' && typeof v.c === 'string' && !!marketplaceFor(v.k) && isSpKind(v.t) && v.e > now.getTime() ? v : null;
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}${SP_OAUTH_PATH}/start?t=${encodeURIComponent(token)}`;
}

// ── State: carried through Amazon and back ────────────────────────────────────

/** c = client (null when the seller started from Amazon's side: an admin links it afterwards). n is also kept in a cookie. */
export interface SpState { p: 'state'; c: string | null; k: string; t: SpKind; u: string | null; n: string; e: number }

export function makeState(input: { clientId: string | null; country: string; kind?: SpKind; invitedById: string | null }, now = new Date(), appSecret = secret()): { state: string; nonce: string } {
  const nonce = randomBytes(18).toString('base64url');
  const state = pack({ p: 'state', c: input.clientId, k: input.country, t: input.kind ?? 'seller', u: input.invitedById, n: nonce, e: now.getTime() + STATE_MINUTES * 60_000 } satisfies SpState, appSecret);
  return { state, nonce };
}

/** Valid only when signed by us, not expired, and the browser still holds the matching cookie. */
export function readState(state: string | null | undefined, cookieNonce: string | null | undefined, now = new Date(), appSecret = secret()): SpState | null {
  const v = unpack<SpState>(state, appSecret);
  if (!v || v.p !== 'state' || !v.n || !cookieNonce || !safeEqual(v.n, cookieNonce) || v.e <= now.getTime() || !marketplaceFor(v.k) || !isSpKind(v.t)) return null;
  return v;
}

/** Amazon's id for the account that authorised us: a merchant token (A1B2C3D4E5F6G7) or a vendor group (amzn1.vg.1234567). */
export function isSellingPartnerId(v: string | null | undefined): v is string {
  return !!v && /^[A-Za-z0-9][A-Za-z0-9._-]{5,79}$/.test(v);
}

// ── Addresses ─────────────────────────────────────────────────────────────────

export function spRedirectUri(origin: string): string {
  return `${origin.replace(/\/$/, '')}${SP_OAUTH_PATH}/callback`;
}

export function spLoginUri(origin: string): string {
  return `${origin.replace(/\/$/, '')}${SP_OAUTH_PATH}/start`;
}

/** The consent page for our app in Seller Central or Vendor Central. A Draft app must be authorised with version=beta. */
export function buildSpConsentUrl(app: Pick<SpCredentials, 'applicationId' | 'draft'>, marketplace: SpMarketplace, state: string, kind: SpKind = 'seller'): string {
  const u = new URL('/apps/authorize/consent', kind === 'vendor' ? marketplace.vendorCentral : marketplace.sellerCentral);
  u.searchParams.set('application_id', app.applicationId);
  u.searchParams.set('state', state);
  if (app.draft) u.searchParams.set('version', 'beta');
  return u.toString();
}

/** When the seller started from Amazon (Appstore / Manage Your Apps): send them back to Amazon's own callback. */
export function buildAmazonCallbackUrl(amazonCallbackUri: string, amazonState: string, state: string, redirectUri: string, draft: boolean): string {
  const u = new URL(amazonCallbackUri);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('amazon_state', amazonState);
  u.searchParams.set('state', state);
  if (draft) u.searchParams.set('version', 'beta');
  return u.toString();
}

// ── Tokens ────────────────────────────────────────────────────────────────────

type FetchLike = typeof fetch;
export interface SpTokenResult { accessToken: string; refreshToken: string | null; expiresAt: Date }

function friendly(error: string | undefined, description: string | undefined): string {
  if (error === 'invalid_grant') return 'Amazon says this authorisation has expired or was withdrawn. The brand must authorise Backbone again.';
  if (error === 'invalid_client') return 'Amazon rejected the app keys. Check AMAZON_SP_CLIENT_ID and AMAZON_SP_CLIENT_SECRET in Vercel.';
  if (description && /redirect_uri/i.test(description)) return 'Amazon rejected the return address. The OAuth Redirect URI in the Amazon app must be exactly the one shown in Desk.';
  return description || error || 'Amazon login request failed.';
}

async function tokenRequest(form: Record<string, string>, fetchImpl: FetchLike, now: Date): Promise<SpTokenResult> {
  let res: Response;
  try {
    res = await fetchImpl(SP_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams(form).toString(),
    });
  } catch (e) {
    throw new AmazonApiError(`Could not reach Amazon: ${(e as Error).message}`, 0);
  }
  const json = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || json.error || !json.access_token) throw new AmazonApiError(friendly(json.error, json.error_description), res.status);
  return { accessToken: json.access_token, refreshToken: json.refresh_token ?? null, expiresAt: new Date(now.getTime() + (json.expires_in ?? 3600) * 1000) };
}

/** The one-time spapi_oauth_code (valid 5 minutes) -> an access token and the long-lived refresh token. */
export function exchangeSpCode(app: SpCredentials, redirectUri: string, code: string, fetchImpl: FetchLike = fetch, now = new Date()): Promise<SpTokenResult> {
  return tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: app.clientId, client_secret: app.clientSecret }, fetchImpl, now);
}

export function refreshSpToken(app: SpCredentials, refreshToken: string, fetchImpl: FetchLike = fetch, now = new Date()): Promise<SpTokenResult> {
  return tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: app.clientId, client_secret: app.clientSecret }, fetchImpl, now);
}

// ── Yearly re-authorisation ───────────────────────────────────────────────────

export function authDaysLeft(consentAt: Date, now = new Date()): number {
  return Math.floor((consentAt.getTime() + AUTH_DAYS * 86_400_000 - now.getTime()) / 86_400_000);
}

export function authState(consentAt: Date, now = new Date()): 'ok' | 'warn' | 'expired' {
  const left = authDaysLeft(consentAt, now);
  return left < 0 ? 'expired' : left <= AUTH_WARN_DAYS ? 'warn' : 'ok';
}
