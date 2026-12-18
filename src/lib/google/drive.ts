import { createSign } from 'crypto';
import { isStaging } from '@/lib/env';
import { loadLink } from '@/lib/google/driveLink';
import { refreshAccessToken } from '@/lib/google/driveOAuth';

// A small Google Drive client that signs in as a "service account" (a robot Google identity). Used to keep
// payslips in YOUR Drive, each one shared only with its own employee's email, and to keep weekly backups.
// The key lives only in the server's environment (GOOGLE_SERVICE_ACCOUNT_JSON) and is never sent anywhere
// except to Google to get a short-lived access token.

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive';

export class DriveError extends Error {
  constructor(message: string, public status = 0, public reason = '') { super(message); this.name = 'DriveError'; }
}

interface ServiceAccountKey { client_email: string; private_key: string; token_uri?: string }

/** The key can be pasted as plain JSON or as base64 of that JSON (easier to store in an env var). */
export function parseServiceAccount(raw: string | undefined = process.env.GOOGLE_SERVICE_ACCOUNT_JSON): ServiceAccountKey | null {
  if (!raw?.trim()) return null;
  const tryJson = (s: string) => { try { return JSON.parse(s) as ServiceAccountKey; } catch { return null; } };
  const key = tryJson(raw.trim()) ?? tryJson(Buffer.from(raw.trim(), 'base64').toString('utf8'));
  if (!key?.client_email || !key.private_key) return null;
  return { ...key, private_key: key.private_key.replace(/\\n/g, '\n') };
}

export const driveConfigured = () => !!parseServiceAccount();

/**
 * How Drive is reached right now, and where the folders are.
 *  - "service": a service account key in the server settings (works with a Shared Drive), folders from the *_FOLDER_ID settings.
 *  - "oauth": an admin pressed "Connect Google Drive" in Settings; files live in that person's own Drive and use their storage.
 */
export interface DriveSetup { mode: 'service' | 'oauth'; account: string | null; folders: { payslips?: string; backups?: string; finance?: string } }

export async function driveSetup(): Promise<DriveSetup | null> {
  if (isStaging()) return null; // staging never writes to the company Drive
  const key = parseServiceAccount();
  if (key) return { mode: 'service', account: key.client_email, folders: { payslips: payslipFolderId(), backups: backupFolderId(), finance: financeFolderId() } };
  const link = await loadLink();
  if (!link) return null;
  const { payslips, backups, finance } = link.folders;
  return { mode: 'oauth', account: link.email, folders: { payslips: payslips || undefined, backups: backups || undefined, finance: finance || undefined } };
}
export const payslipFolderId = () => process.env.PAYSLIP_DRIVE_FOLDER_ID?.trim() || undefined;
export const backupFolderId  = () => process.env.BACKUP_DRIVE_FOLDER_ID?.trim() || payslipFolderId();

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

let cached: { token: string; expires: number; who: string } | null = null;

/** Forget the short-lived access token (after disconnecting, or when a different account is connected). */
export const dropDriveToken = () => { cached = null; };

/** Asks Google for a one-hour access token: with the service account's private key, or with the connected person's refresh token. */
export async function accessToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const key = parseServiceAccount();
  if (!key) {
    const link = await loadLink();
    if (!link) throw new DriveError('Google Drive is not connected. Press "Connect Google Drive" in Settings.', 0, 'not_configured');
    const who = `oauth:${link.refreshToken.slice(-16)}`;
    if (cached && cached.who === who && cached.expires > Date.now() + 60_000) return cached.token;
    const t = await refreshAccessToken(link.refreshToken, fetchImpl);
    cached = { token: t.token, expires: Date.now() + t.expiresIn * 1000, who };
    return cached.token;
  }
  const who = `service:${key.client_email}`;
  if (cached && cached.who === who && cached.expires > Date.now() + 60_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const claim = { iss: key.client_email, scope: SCOPE, aud: key.token_uri ?? 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 };
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(claim))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key);
  const assertion = `${unsigned}.${b64url(signature)}`;

  const res = await fetchImpl(claim.aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  const json = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new DriveError(`Google refused the sign-in: ${json.error_description ?? res.status}`, res.status, 'auth');
  cached = { token: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000, who };
  return cached.token;
}

async function call<T>(url: string, init: RequestInit & { headers?: Record<string, string> } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  const token = await accessToken(fetchImpl);
  const res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({})) as { error?: { message?: string; errors?: { reason?: string }[] } } & Record<string, unknown>;
  if (!res.ok) throw new DriveError(friendly(json.error?.message, res.status), res.status, json.error?.errors?.[0]?.reason ?? '');
  return json as T;
}

/** For features that build their own Drive calls (client folders): the same signed-in, error-translating caller. */
export const driveCall = call;
export const DRIVE_API = API;

function friendly(msg: string | undefined, status: number): string {
  if (status === 404) return 'Google Drive cannot find that folder or file. If you use a service account, share the folder with its email (as Editor) and check the folder id; if you connected with Google, press "Connect Google Drive" in Settings again.';
  if (status === 403) return `Google Drive refused access: ${msg ?? 'permission denied'}. Check that the account is still connected in Settings.`;
  return `Google Drive error: ${msg ?? status}`;
}

export interface DriveFile { id: string; name: string; webViewLink?: string; createdTime?: string }

/** Uploads one file into a folder. Viewers cannot copy or re-share it. */
export async function uploadFile(opts: { name: string; mimeType: string; body: Buffer; folderId: string; /** false: readers may download it (a robot that reads it). */ locked?: boolean }, fetchImpl: typeof fetch = fetch): Promise<DriveFile> {
  const boundary = `di${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ name: opts.name, parents: [opts.folderId], mimeType: opts.mimeType, copyRequiresWriterPermission: opts.locked !== false, writersCanShare: false });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${opts.mimeType}\r\n\r\n`),
    opts.body,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  return call<DriveFile>(`${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  }, fetchImpl);
}

/** Gives ONE email address read-only access to a file. Nobody else is added. */
export async function shareWithEmail(fileId: string, email: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const send = (notify: boolean) => call<unknown>(
    `${API}/files/${fileId}/permissions?supportsAllDrives=true&sendNotificationEmail=${notify}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email }) },
    fetchImpl,
  );
  try { await send(false); }
  catch (e) {
    // Addresses that are not Google accounts can only be shared with by sending Google's own invitation email.
    if (e instanceof DriveError && /notif/i.test(e.message)) await send(true); else throw e;
  }
}

export const deleteFile = (fileId: string, fetchImpl: typeof fetch = fetch) =>
  call<void>(`${API}/files/${fileId}?supportsAllDrives=true`, { method: 'DELETE' }, fetchImpl);

export async function listFolder(folderId: string, namePrefix: string, fetchImpl: typeof fetch = fetch): Promise<DriveFile[]> {
  const q = `'${folderId}' in parents and trashed = false and name contains '${namePrefix.replace(/'/g, '')}'`;
  const r = await call<{ files?: DriveFile[] }>(
    `${API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20desc&pageSize=100&fields=files(id,name,createdTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`, {}, fetchImpl);
  return r.files ?? [];
}

/** For the Settings screen: who are we signed in as, and can we see the folder? */
export async function checkFolder(folderId: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string; name: string; canAddFiles: boolean }> {
  const f = await call<{ id: string; name: string; capabilities?: { canAddChildren?: boolean } }>(
    `${API}/files/${folderId}?fields=id,name,capabilities(canAddChildren)&supportsAllDrives=true`, {}, fetchImpl);
  return { id: f.id, name: f.name, canAddFiles: !!f.capabilities?.canAddChildren };
}

export const financeFolderId = () => process.env.FINANCE_DRIVE_FOLDER_ID?.trim() || undefined;

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const folderCache = new Map<string, Promise<string>>();

/** The id of the folder called `name` inside `parentId`, making it if it is not there yet. */
export function ensureFolder(parentId: string, name: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const key = `${parentId}/${name}`;
  const hit = folderCache.get(key);
  if (hit) return hit;
  const work = (async () => {
    const q = `'${parentId}' in parents and name = '${name.replace(/'/g, "\'")}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const found = await call<{ files?: { id: string }[] }>(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`, {}, fetchImpl);
    if (found.files?.[0]) return found.files[0].id;
    const made = await call<{ id: string }>(`${API}/files?supportsAllDrives=true&fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
    }, fetchImpl);
    return made.id;
  })();
  folderCache.set(key, work);
  work.catch(() => folderCache.delete(key)); // a failed attempt must not be remembered
  return work;
}

/** Replaces the content of an existing file (its id and place stay the same). */
export const updateFileContent = (fileId: string, mimeType: string, body: Buffer, fetchImpl: typeof fetch = fetch) =>
  call<{ id: string }>(`${UPLOAD}/files/${fileId}?uploadType=media&supportsAllDrives=true&fields=id`, { method: 'PATCH', headers: { 'Content-Type': mimeType }, body: new Uint8Array(body) }, fetchImpl);

/** Reads a file's bytes. */
export async function downloadFile(fileId: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const token = await accessToken(fetchImpl);
  const res = await fetchImpl(`${API}/files/${fileId}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new DriveError(friendly(undefined, res.status), res.status);
  return Buffer.from(await res.arrayBuffer());
}

/** Moves a file to the Drive bin (it can still be restored there) instead of erasing it. */
export const trashFile = (fileId: string, fetchImpl: typeof fetch = fetch) =>
  call<unknown>(`${API}/files/${fileId}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }, fetchImpl);

/** Every file directly inside a folder (not trashed), oldest first. */
export async function listChildren(folderId: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string; name: string; mimeType: string }[]> {
  const out: { id: string; name: string; mimeType: string }[] = [];
  let pageToken = '';
  for (let i = 0; i < 100; i++) {
    const q = `'${folderId}' in parents and trashed = false`;
    const r = await call<{ files?: { id: string; name: string; mimeType: string }[]; nextPageToken?: string }>(
      `${API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime&pageSize=200&fields=nextPageToken,files(id,name,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`, {}, fetchImpl);
    out.push(...(r.files ?? []));
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return out;
}

export const serviceAccountEmail = () => parseServiceAccount()?.client_email ?? null;
export const resetDriveTokenForTests = () => { cached = null; };

/** Proposal decks and docs Desk's Google account can see ("proposal" in the name), changed in the last `days` days. */
export async function findProposalFiles(days = 120, fetchImpl: typeof fetch = fetch): Promise<{ id: string; name: string; modifiedTime: string; url: string | null; mimeType: string }[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const folder = process.env.PROPOSALS_DRIVE_FOLDER_ID?.trim();
  const q = `name contains 'proposal' and trashed = false and modifiedTime > '${since}'${folder ? ` and '${folder}' in parents` : ''}`;
  const r = await call<{ files?: { id: string; name: string; modifiedTime: string; webViewLink?: string; mimeType: string }[] }>(
    `${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=200&fields=files(id,name,modifiedTime,webViewLink,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`, {}, fetchImpl);
  return (r.files ?? []).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, url: f.webViewLink ?? null, mimeType: f.mimeType }));
}

/** The text of a Google Doc or Slides deck (other kinds: empty, the link is still kept). */
export async function exportText(fileId: string, mimeType: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (mimeType !== 'application/vnd.google-apps.document' && mimeType !== 'application/vnd.google-apps.presentation') return '';
  const token = await accessToken(fetchImpl);
  const res = await fetchImpl(`${API}/files/${fileId}/export?mimeType=text/plain`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new DriveError(friendly(undefined, res.status), res.status, '');
  return (await res.text()).slice(0, 200_000);
}
