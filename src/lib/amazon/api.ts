// A thin Amazon Ads API client: the three headers every call needs, JSON in and out, a wait-and-retry on 429, and
// errors an admin can read. Tokens are passed in; this file never reads the database or logs a header.

export class AmazonApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public detail?: string) {
    super(message);
  }
  /** 401/403 on a call that needs write access: the account is linked with Viewer access. */
  get isAuthError() { return this.status === 401 || this.status === 403; }
}

type FetchLike = typeof fetch;

export interface AdsCall {
  host: string;            // https://advertising-api(-eu|-fe).amazon.com
  path: string;            // /v2/profiles
  accessToken: string;
  clientId: string;        // Amazon-Advertising-API-ClientId
  profileId?: string;      // Amazon-Advertising-API-Scope (left out for /v2/profiles)
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  contentType?: string;    // e.g. application/vnd.spCampaign.v3+json
  accept?: string;
}

export interface CallOptions { fetchImpl?: FetchLike; retries?: number; sleep?: (ms: number) => Promise<void> }

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Seconds to wait from a Retry-After header (seconds or a date), else an exponential back-off, capped at 20 s. */
export function retryDelayMs(retryAfter: string | null, attempt: number, now = Date.now()): number {
  if (retryAfter) {
    const s = Number(retryAfter);
    if (Number.isFinite(s)) return Math.min(20_000, Math.max(0, s * 1000));
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.min(20_000, Math.max(0, at - now));
  }
  return Math.min(20_000, 1000 * 2 ** attempt);
}

export async function adsRequest<T>(call: AdsCall, opts: CallOptions = {}): Promise<{ status: number; data: T }> {
  const { fetchImpl = fetch, retries = 3, sleep = defaultSleep } = opts;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${call.accessToken}`,
    'Amazon-Advertising-API-ClientId': call.clientId,
    Accept: call.accept ?? call.contentType ?? 'application/json',
  };
  if (call.profileId) headers['Amazon-Advertising-API-Scope'] = call.profileId;
  if (call.body !== undefined) headers['Content-Type'] = call.contentType ?? 'application/json';

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(`${call.host}${call.path}`, {
        method: call.method ?? 'GET', headers,
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
      });
    } catch (e) {
      throw new AmazonApiError(`Could not reach Amazon Ads: ${(e as Error).message}`, 0);
    }
    if (res.status === 429 && attempt < retries) {
      await sleep(retryDelayMs(res.headers.get('retry-after'), attempt));
      continue;
    }
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!res.ok) throw errorFrom(res.status, json);
    return { status: res.status, data: json as T };
  }
}

function errorFrom(status: number, json: unknown): AmazonApiError {
  const j = (json && typeof json === 'object' ? json : {}) as { code?: string; message?: string; details?: string; detail?: string };
  const detail = j.detail ?? j.details ?? (typeof json === 'string' ? json.slice(0, 300) : undefined);
  const msg =
    status === 401 ? 'Amazon refused this call (401). For a write, the account is linked with Viewer access only.'
    : status === 403 ? 'Amazon says this login may not use this account (403).'
    : status === 429 ? 'Amazon is throttling requests (429). Try again in a minute.'
    : j.message || detail || `Amazon Ads request failed (${status}).`;
  return new AmazonApiError(msg, status, j.code, detail);
}

// ── Profiles ─────────────────────────────────────────────────────────────────

export interface AmazonProfile {
  profileId: number | string;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  dailyBudget?: number;
  accountInfo?: { marketplaceStringId?: string; id?: string; type?: string; name?: string; validPaymentMethod?: boolean };
}

export async function listProfiles(host: string, accessToken: string, clientId: string, opts?: CallOptions): Promise<AmazonProfile[]> {
  const { data } = await adsRequest<AmazonProfile[]>({ host, path: '/v2/profiles', accessToken, clientId }, opts);
  return Array.isArray(data) ? data : [];
}
