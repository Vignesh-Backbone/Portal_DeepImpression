import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The saved connection is mocked: these tests never touch a database.
let link: { refreshToken: string; email: string | null; folders: { payslips: string; backups: string; finance: string } } | null = null;
vi.mock('@/lib/google/driveLink', () => ({ loadLink: async () => link }));

import { accessToken, driveSetup, dropDriveToken } from './drive';
import { OAUTH_SCOPES, authUrl, emailFromIdToken, exchangeCode, oauthClient, refreshAccessToken } from './driveOAuth';

const client = { id: 'cid.apps.googleusercontent.com', secret: 'csecret' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const idToken = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.y`;

beforeEach(() => {
  link = null; dropDriveToken();
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  process.env.GOOGLE_DRIVE_CLIENT_ID = client.id; process.env.GOOGLE_DRIVE_CLIENT_SECRET = client.secret;
});
afterEach(() => { delete process.env.GOOGLE_DRIVE_CLIENT_ID; delete process.env.GOOGLE_DRIVE_CLIENT_SECRET; });

describe('Connect Google Drive (sign in as a person, not a robot)', () => {
  it('asks only for access to files the portal makes, plus the email to show who is connected', () => {
    const u = new URL(authUrl(client, 'https://desk.example/cb', 'STATE'));
    expect(u.searchParams.get('scope')).toBe(OAUTH_SCOPES);
    expect(OAUTH_SCOPES).toContain('auth/drive.file');
    expect(OAUTH_SCOPES).not.toMatch(/auth\/drive(\s|$)/); // never the whole Drive
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('state')).toBe('STATE');
    expect(u.searchParams.get('redirect_uri')).toBe('https://desk.example/cb');
  });

  it('reads the client from the Drive settings only, and says nothing is set otherwise', () => {
    expect(oauthClient({ GOOGLE_DRIVE_CLIENT_ID: 'a', GOOGLE_DRIVE_CLIENT_SECRET: 'b' })).toEqual({ id: 'a', secret: 'b' });
    expect(oauthClient({ GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 'd' })).toBeNull();
    expect(oauthClient({})).toBeNull();
  });

  it('reads the email out of the id token, and copes with junk', () => {
    expect(emailFromIdToken(idToken('person@example.com'))).toBe('person@example.com');
    expect(emailFromIdToken('nonsense')).toBeNull();
    expect(emailFromIdToken(undefined)).toBeNull();
  });

  it('swaps the one-time code for a refresh token and the account email', async () => {
    const f = vi.fn(async () => json({ refresh_token: 'RT', id_token: idToken('me@gmail.com'), access_token: 'AT' }));
    expect(await exchangeCode(client, 'CODE', 'https://desk.example/cb', f as unknown as typeof fetch)).toEqual({ refreshToken: 'RT', email: 'me@gmail.com' });
    const body = new URLSearchParams((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('CODE');
  });

  it('explains what to do when Google gives no lasting access, or refuses', async () => {
    await expect(exchangeCode(client, 'C', 'u', (async () => json({ access_token: 'AT' })) as unknown as typeof fetch)).rejects.toThrow(/lasting access/);
    await expect(exchangeCode(client, 'C', 'u', (async () => json({ error: 'invalid_grant', error_description: 'Bad code' }, 400)) as unknown as typeof fetch)).rejects.toThrow(/Bad code/);
  });

  it('uses the connected account for Drive calls and reuses the one-hour token', async () => {
    link = { refreshToken: 'RT-1234567890abcdef', email: 'me@gmail.com', folders: { payslips: 'P', backups: 'B', finance: 'F' } };
    const f = vi.fn(async () => json({ access_token: 'AT1', expires_in: 3600 }));
    expect(await accessToken(f as unknown as typeof fetch)).toBe('AT1');
    expect(await accessToken(f as unknown as typeof fetch)).toBe('AT1');
    expect(f).toHaveBeenCalledTimes(1);
    expect(await driveSetup()).toEqual({ mode: 'oauth', account: 'me@gmail.com', folders: { payslips: 'P', backups: 'B', finance: 'F' } });
  });

  it('is "not connected" with no key and no saved connection, and asks to reconnect when Google withdrew access', async () => {
    expect(await driveSetup()).toBeNull();
    await expect(accessToken((async () => json({})) as unknown as typeof fetch)).rejects.toThrow(/Connect Google Drive/);
    await expect(refreshAccessToken('RT', (async () => json({ error: 'invalid_grant' }, 400)) as unknown as typeof fetch)).rejects.toThrow(/Connect Google Drive/);
  });

  it('a switched connection does not reuse the old account\'s token', async () => {
    link = { refreshToken: 'AAAA-first-account-token', email: 'a@gmail.com', folders: { payslips: 'P', backups: 'B', finance: 'F' } };
    await accessToken((async () => json({ access_token: 'TOKEN-A', expires_in: 3600 })) as unknown as typeof fetch);
    link = { refreshToken: 'BBBB-second-account-token', email: 'b@gmail.com', folders: { payslips: 'P', backups: 'B', finance: 'F' } };
    expect(await accessToken((async () => json({ access_token: 'TOKEN-B', expires_in: 3600 })) as unknown as typeof fetch)).toBe('TOKEN-B');
  });
});
