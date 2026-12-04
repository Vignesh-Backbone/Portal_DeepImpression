import { DriveError } from '@/lib/google/drive';

// Signing the portal in to a person's own Google Drive ("Connect Google Drive").
// Only the narrow drive.file permission is asked for: the portal can see and change files it made itself, and nothing else
// in that Drive. "openid email" is only there so Settings can show which account is connected.

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
export const OAUTH_SCOPES = 'openid email https://www.googleapis.com/auth/drive.file';

export interface OAuthClient { id: string; secret: string }

/** GOOGLE_DRIVE_CLIENT_ID / _SECRET. (The old Google sign-in keys are not reused: that client has no Drive redirect set up.) */
export function oauthClient(env: Record<string, string | undefined> = process.env): OAuthClient | null {
  const id = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const secret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export function authUrl(client: OAuthClient, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: client.id, redirect_uri: redirectUri, response_type: 'code', scope: OAUTH_SCOPES, state,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false',
  });
  return `${AUTH}?${q.toString()}`;
}

/** The email inside Google's id_token. It came straight from Google over TLS in the token reply, so it is read, not re-verified. */
export function emailFromIdToken(idToken: string | undefined): string | null {
  try {
    const payload = JSON.parse(Buffer.from((idToken ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: string };
    return payload.email ?? null;
  } catch { return null; }
}

async function postForm(url: string, body: Record<string, string>, fetchImpl: typeof fetch) {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => ({})) as Record<string, string | number | undefined>;
  return { ok: res.ok, status: res.status, json };
}

export async function exchangeCode(client: OAuthClient, code: string, redirectUri: string, fetchImpl: typeof fetch = fetch): Promise<{ refreshToken: string; email: string | null }> {
  const r = await postForm(TOKEN, { code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }, fetchImpl);
  if (!r.ok) throw new DriveError(`Google refused the sign-in: ${r.json.error_description ?? r.json.error ?? r.status}`, r.status, 'auth');
  const refreshToken = r.json.refresh_token as string | undefined;
  if (!refreshToken) throw new DriveError('Google did not give the portal lasting access. Remove the portal under myaccount.google.com/permissions and connect again.', 0, 'no_refresh_token');
  return { refreshToken, email: emailFromIdToken(r.json.id_token as string | undefined) };
}

export async function refreshAccessToken(refreshToken: string, fetchImpl: typeof fetch = fetch): Promise<{ token: string; expiresIn: number }> {
  const client = oauthClient();
  if (!client) throw new DriveError('Google Drive is connected, but GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET are missing from the server settings.', 0, 'not_configured');
  const r = await postForm(TOKEN, { refresh_token: refreshToken, client_id: client.id, client_secret: client.secret, grant_type: 'refresh_token' }, fetchImpl);
  if (!r.ok || !r.json.access_token) {
    const gone = r.json.error === 'invalid_grant';
    throw new DriveError(gone ? 'Google Drive access was withdrawn or has expired. Press "Connect Google Drive" in Settings to connect again.' : `Google refused the sign-in: ${r.json.error_description ?? r.status}`, r.status, gone ? 'revoked' : 'auth');
  }
  return { token: r.json.access_token as string, expiresIn: Number(r.json.expires_in ?? 3600) };
}

/** Best effort: tells Google the portal no longer needs access. */
export async function revokeToken(token: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await postForm(REVOKE, { token }, fetchImpl).catch(() => {});
}
