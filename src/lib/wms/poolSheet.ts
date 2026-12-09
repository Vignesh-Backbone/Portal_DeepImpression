/**
 * The warehouse pool's Google Sheet: reading it whole, adding rows, and changing cells of one row.
 * The portal signs in with its own Google connection, which can only open files it made itself, so the sheet is
 * created here (from the starting workbook) and its id kept in the company settings.
 */
import { prisma } from '@/lib/prisma';
import { DRIVE_API, DriveError, driveCall, ensureFolder } from '@/lib/google/drive';
import { TABS, toCells, toRows, type Book, type Row, type TabName } from '@/lib/wms/pool';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const POOL_FOLDER = 'Backbone Desk – Warehouse';
const NAMES = Object.keys(TABS) as TabName[];

export class PoolError extends Error {}
const explain = (e: unknown): never => {
  const m = e instanceof Error ? e.message : String(e);
  if (/Sheets API has not been used|sheets\.googleapis\.com.*disabled|SERVICE_DISABLED/i.test(m)) throw new PoolError('The Google Sheets API is switched off for the portal\'s Google project. Switch it on in Google Cloud (APIs & Services → Enable APIs → Google Sheets API), then try again.');
  throw e instanceof DriveError ? new PoolError(m.replace('Google Drive', 'Google')) : e;
};

export async function poolSettings(): Promise<{ sheetId: string | null; clientId: string | null }> {
  const s = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { wmsPoolSheetId: true, wmsPoolClientId: true } });
  return { sheetId: s?.wmsPoolSheetId ?? null, clientId: s?.wmsPoolClientId ?? null };
}
export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

let cache: { at: number; id: string; book: Book } | null = null;
export const forgetBook = () => { cache = null; };

/** Every tab of the sheet. Kept for a few seconds; anything that writes reads it fresh first. */
export async function readBook(fresh = false): Promise<Book | null> {
  const { sheetId } = await poolSettings();
  if (!sheetId) return null;
  if (!fresh && cache && cache.id === sheetId && Date.now() - cache.at < 15_000) return cache.book;
  const q = NAMES.map((n) => `ranges=${encodeURIComponent(n)}`).join('&');
  const res = await driveCall<{ valueRanges?: { values?: unknown[][] }[] }>(`${SHEETS}/${sheetId}/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`).catch(explain);
  const book = Object.fromEntries(NAMES.map((n, i) => [n, toRows(res.valueRanges?.[i]?.values)])) as Book;
  cache = { at: Date.now(), id: sheetId, book };
  return book;
}

/** Adds rows at the end of a tab. */
export async function appendRows(tab: TabName, rows: Row[]): Promise<void> {
  if (!rows.length) return;
  const { sheetId } = await poolSettings();
  if (!sheetId) throw new PoolError('The warehouse database has not been set up yet.');
  await driveCall(`${SHEETS}/${sheetId}/values/${encodeURIComponent(`${tab}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows.map((r) => toCells(tab, r)) }),
  }).catch(explain);
  forgetBook();
}

/** Rewrites the rows of a tab that match, found by their place in a fresh read. `change` returns the new row, or null to leave it. */
export async function updateRows(tab: TabName, change: (row: Row) => Row | null): Promise<number> {
  const { sheetId } = await poolSettings();
  if (!sheetId) throw new PoolError('The warehouse database has not been set up yet.');
  const res = await driveCall<{ values?: unknown[][] }>(`${SHEETS}/${sheetId}/values/${encodeURIComponent(tab)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`).catch(explain);
  const values = res.values ?? [];
  const head = (values[0] ?? []).map((c) => String(c ?? '').trim());
  if (TABS[tab].some((c) => !head.includes(c))) throw new PoolError(`The "${tab}" tab of the warehouse sheet has lost a column. Its first row must not be changed.`);
  const data: { range: string; values: (string | number)[][] }[] = [];
  values.slice(1).forEach((cells, i) => {
    const row = Object.fromEntries(head.map((h, c) => [h, typeof cells[c] === 'number' ? (cells[c] as number) : String(cells[c] ?? '').trim()])) as Row;
    const next = change(row);
    if (next) data.push({ range: `${tab}!A${i + 2}`, values: [head.map((h) => next[h] ?? '')] });
  });
  if (data.length) {
    await driveCall(`${SHEETS}/${sheetId}/values:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ valueInputOption: 'RAW', data }) }).catch(explain);
    forgetBook();
  }
  return data.length;
}

/** Makes the sheet from the starting workbook (an .xlsx with the tabs of pool.ts) and remembers it. */
export async function createFromWorkbook(body: Buffer, title: string): Promise<string> {
  const folder = await ensureFolder('root', POOL_FOLDER).catch(explain);
  const boundary = `wms${Date.now().toString(36)}`;
  const meta = JSON.stringify({ name: title, parents: [folder], mimeType: 'application/vnd.google-apps.spreadsheet' });
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${XLSX}\r\n\r\n`), body, Buffer.from(`\r\n--${boundary}--`)]);
  const made = await driveCall<{ id: string }>(`${DRIVE_API.replace('/drive/v3', '/upload/drive/v3')}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: new Uint8Array(payload) }).catch(explain);
  // check it is the right kind of workbook before trusting it
  const q = NAMES.map((n) => `ranges=${encodeURIComponent(`${n}!1:1`)}`).join('&');
  const heads = await driveCall<{ valueRanges?: { values?: unknown[][] }[] }>(`${SHEETS}/${made.id}/values:batchGet?${q}`).catch(async (e) => { await trash(made.id); return explain(e); });
  const missing = NAMES.filter((n, i) => { const h = (heads.valueRanges?.[i]?.values?.[0] ?? []).map(String); return TABS[n].some((c) => !h.includes(c)); });
  if (missing.length) { await trash(made.id); throw new PoolError(`That workbook is not a warehouse database: the tab${missing.length > 1 ? 's' : ''} ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing or laid out differently.`); }
  await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: { wmsPoolSheetId: made.id }, create: { id: 'singleton', wmsPoolSheetId: made.id } });
  forgetBook();
  return made.id;
}
const trash = (id: string) => driveCall(`${DRIVE_API}/files/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => undefined);

/** One upload (plan, invoice, e-way bill, GRN) into the warehouse folder. Returns its Drive id. */
export async function saveDocument(name: string, mimeType: string, body: Buffer, shipmentNo: string): Promise<string> {
  const folder = await ensureFolder(await ensureFolder('root', POOL_FOLDER), 'Shipment documents').catch(explain);
  const boundary = `wms${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta = JSON.stringify({ name: `${shipmentNo} - ${name}`, parents: [folder], copyRequiresWriterPermission: true, writersCanShare: false });
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`), body, Buffer.from(`\r\n--${boundary}--`)]);
  const made = await driveCall<{ id: string }>(`${DRIVE_API.replace('/drive/v3', '/upload/drive/v3')}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: new Uint8Array(payload) }).catch(explain);
  return made.id;
}
