/**
 * Command Centre data, read straight from Google Drive. Nothing is copied into the database.
 *
 * The morning run saves one small file per brand per day in the brand's Dashboard_Data folder:
 *   <brand>_delta_<yyyy-MM-dd>.json       Amazon sales per SKU per day (tab DB_SkuDaily)
 *   <brand>_delta_<yyyy-MM-dd>_kam.json   other portals, from the KAM uploads (tab KAM_Upload)
 *
 * The portal reads them with its own read-only robot account (COMMAND_CENTRE_SERVICE_ACCOUNT_JSON), which can
 * see only the folders that were shared with its email. This is kept apart from the Drive connection used for
 * payslips and finance, which stays limited to files the portal made itself.
 */
import { createSign } from 'crypto';
import { DriveError, parseServiceAccount } from '@/lib/google/drive';
import { buildAll, shiftDay, type CommandCentreData, type DeltaRow } from '@/lib/commandCentre';

const API = 'https://www.googleapis.com/drive/v3';
const NAME = /^(.+)_delta_(\d{4}-\d{2}-\d{2})(_kam)?\.json$/;
const WEEKS = 3;          // each file holds 7 days, so 3 files give the last 7 days, the 7 before and a 3-week chart
const CACHE_MS = 10 * 60_000;

const key = () => parseServiceAccount(process.env.COMMAND_CENTRE_SERVICE_ACCOUNT_JSON);
export const commandCentreAccount = () => key()?.client_email ?? null;

let token: { value: string; expires: number } | null = null;
async function accessToken(): Promise<string> {
  const k = key();
  if (!k) throw new DriveError('The Command Centre is not connected to Google Drive yet.', 0, 'not_configured');
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
  const now = Math.floor(Date.now() / 1000), aud = k.token_uri ?? 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud, iat: now, exp: now + 3600 }))}`;
  const assertion = `${unsigned}.${b64(createSign('RSA-SHA256').update(unsigned).sign(k.private_key))}`;
  const res = await fetch(aud, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(15_000) });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new DriveError(`Google refused the Command Centre sign-in: ${json.error_description ?? res.status}`, res.status, 'auth');
  token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return token.value;
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new DriveError(`Google Drive error ${res.status} while reading the Command Centre files.`, res.status);
  return res;
}

interface Found { id: string; name: string; modifiedTime: string; brand: string; runDate: string; kind: 'sales' | 'kam' }

/** Every daily file the robot can see from the last `days` days. */
async function listFiles(days: number): Promise<Found[]> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const q = `name contains '_delta_' and mimeType = 'application/json' and trashed = false and modifiedTime > '${since}'`;
  const all = new Map<string, Found>(); // every copy: two runs can save the same name, and both are read
  let pageToken = '';
  for (let page = 0; page < 30; page++) {
    const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)).json()) as { files?: { id: string; name: string; modifiedTime: string }[]; nextPageToken?: string };
    for (const f of r.files ?? []) {
      const m = NAME.exec(f.name);
      if (m) all.set(f.id, { ...f, brand: m[1], runDate: m[2], kind: m[3] ? 'kam' : 'sales' }); // _ads and _detail files are not used yet
    }
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return [...all.values()];
}

/** Of one brand's files of one kind: the latest, then the latest at least 7 days older, and so on. */
export function pickWeekly<T extends { runDate: string }>(files: T[], weeks = WEEKS): T[] {
  const sorted = [...files].sort((a, b) => b.runDate.localeCompare(a.runDate));
  const out: T[] = [];
  let limit = '9999-12-31';
  for (const f of sorted) {
    if (out.length >= weeks) break;
    if (f.runDate <= limit) { out.push(f); limit = shiftDay(f.runDate, -7); }
  }
  return out;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

let cache: { at: number; today: string; data: CommandCentreData & { files: number; unreadable: string[] } } | null = null;

export async function loadCommandCentre(today: string, fresh = false) {
  if (!fresh && cache && cache.today === today && Date.now() - cache.at < CACHE_MS) return cache.data;
  const groups = new Map<string, Found[]>();
  for (const f of await listFiles(WEEKS * 7 + 10)) { const k = `${f.brand}|${f.kind}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(f); }
  // one run date a week per brand, and every copy saved for that run date (at most 4, newest first)
  const wanted = [...groups.values()].flatMap((g) => {
    const dates = new Set(pickWeekly([...new Map(g.map((f) => [f.runDate, f])).values()]).map((f) => f.runDate));
    return [...dates].flatMap((d) => g.filter((f) => f.runDate === d).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 4));
  });
  const unreadable: string[] = [];
  const rows = await inBatches(wanted, 12, async (f): Promise<DeltaRow | null> => {
    try {
      const json = JSON.parse(await (await get(`${API}/files/${f.id}?alt=media&supportsAllDrives=true`)).text()) as { tabs?: unknown };
      return { brand: f.brand, kind: f.kind, runDate: f.runDate, tabs: json.tabs ?? {}, stamp: f.modifiedTime };
    } catch { unreadable.push(f.name); return null; }
  });
  const data = { ...buildAll(rows.filter((r): r is DeltaRow => !!r), today), files: wanted.length, unreadable };
  cache = { at: Date.now(), today, data };
  return data;
}
