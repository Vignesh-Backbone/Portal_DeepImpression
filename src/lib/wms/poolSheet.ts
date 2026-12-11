/**
 * The warehouse pool's Google Sheet, through Google Drive only (no Sheets API): the Desk downloads the sheet as
 * .xlsx, changes rows in memory, and uploads the whole file once when an action is done (see commit()).
 * The portal's Google connection can only open files it made itself, so the sheet is created here from the
 * starting workbook and its id kept in the company settings.
 */
import { prisma } from '@/lib/prisma';
import { DRIVE_API, DriveError, accessToken, driveCall, ensureFolder, updateFileContent } from '@/lib/google/drive';
import { type Book, type Row, type TabName } from '@/lib/wms/pool';
import { buildWorkbook, parseWorkbook } from '@/lib/wms/poolBook';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const UPLOAD = DRIVE_API.replace('/drive/v3', '/upload/drive/v3');
export const POOL_FOLDER = 'Backbone Desk – Warehouse';

export class PoolError extends Error {}
const explain = (e: unknown): never => { throw e instanceof DriveError ? new PoolError(e.message) : e; };
const notSetUp = () => new PoolError('The warehouse database has not been set up yet.');

export async function poolSettings(): Promise<{ sheetId: string | null; clientId: string | null; pickups: string[] }> {
  const s = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { wmsPoolSheetId: true, wmsPoolClientId: true, wmsShiprocketPickups: true } });
  return { sheetId: s?.wmsPoolSheetId ?? null, clientId: s?.wmsPoolClientId ?? null, pickups: s?.wmsShiprocketPickups ?? [] };
}
export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

const stampOf = (id: string) => driveCall<{ modifiedTime?: string }>(`${DRIVE_API}/files/${id}?fields=modifiedTime&supportsAllDrives=true`).then((f) => f.modifiedTime ?? '').catch(explain);
async function download(id: string): Promise<Book> {
  const res = await fetch(`${DRIVE_API}/files/${id}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new PoolError(res.status === 404 ? 'Google Drive cannot find the warehouse sheet. Was it deleted or moved to the bin?' : `Google Drive could not send the warehouse sheet (${res.status}). Try again.`);
  const parsed = parseWorkbook(Buffer.from(await res.arrayBuffer()));
  if (!parsed.book) throw new PoolError(`The warehouse sheet has been changed by hand: the tab${parsed.missing.length > 1 ? 's' : ''} ${parsed.missing.join(', ')} ${parsed.missing.length > 1 ? 'are' : 'is'} missing or lost a column. Restore it from the sheet's version history.`);
  return parsed.book;
}

let cache: { at: number; id: string; book: Book } | null = null;
/** The rows an action is working on, and the sheet's change time when they were read. */
let work: { id: string; book: Book; stamp: string; dirty: boolean } | null = null;
export const forgetBook = () => { cache = null; };

/** Every tab of the sheet. Kept for a few seconds for the screens; `fresh` starts an action on a new download. */
export async function readBook(fresh = false): Promise<Book | null> {
  const { sheetId } = await poolSettings();
  if (!sheetId) return null;
  if (!fresh && cache && cache.id === sheetId && Date.now() - cache.at < 15_000) return cache.book;
  const stamp = fresh ? await stampOf(sheetId) : '';
  const book = await download(sheetId);
  cache = { at: Date.now(), id: sheetId, book };
  if (fresh) work = { id: sheetId, book: structuredClone(book), stamp, dirty: false };
  return fresh ? work!.book : book;
}

/** Adds rows at the end of a tab (in memory, until commit). */
export async function appendRows(tab: TabName, rows: Row[]): Promise<void> {
  if (!work) throw notSetUp();
  if (!rows.length) return;
  work.book[tab].push(...rows); work.dirty = true;
}

/** Changes the rows of a tab that match (in memory, until commit). `change` returns the new row, or null to leave it. */
export async function updateRows(tab: TabName, change: (row: Row) => Row | null): Promise<number> {
  if (!work) throw notSetUp();
  let n = 0;
  work.book[tab] = work.book[tab].map((r) => { const next = change(r); if (next) n++; return next ?? r; });
  if (n) work.dirty = true;
  return n;
}

/** Writes the action's changes to the sheet in one upload. Refuses if the sheet changed since it was read. */
export async function commit(): Promise<void> {
  const w = work; work = null;
  if (!w?.dirty) return;
  if ((await stampOf(w.id)) !== w.stamp) { forgetBook(); throw new PoolError('The warehouse sheet was changed by someone else at the same moment. Nothing was saved: please do it again.'); }
  await updateFileContent(w.id, XLSX_MIME, buildWorkbook(w.book)).catch(explain);
  cache = { at: Date.now(), id: w.id, book: w.book };
}
export const discard = () => { work = null; };

const multipart = (meta: object, mimeType: string, body: Buffer) => {
  const boundary = `wms${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`), body, Buffer.from(`\r\n--${boundary}--`)]);
  return driveCall<{ id: string }>(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: new Uint8Array(payload) }).catch(explain);
};

/** Makes the sheet from the starting workbook (an .xlsx with the tabs of pool.ts) and remembers it. */
export async function createFromWorkbook(body: Buffer, title: string): Promise<string> {
  let parsed: ReturnType<typeof parseWorkbook>;
  try { parsed = parseWorkbook(body); } catch { throw new PoolError('That file could not be read as an Excel workbook.'); }
  if (!parsed.book) throw new PoolError(`That workbook is not a warehouse database: the tab${parsed.missing.length > 1 ? 's' : ''} ${parsed.missing.join(', ')} ${parsed.missing.length > 1 ? 'are' : 'is'} missing or laid out differently.`);
  const folder = await ensureFolder('root', POOL_FOLDER).catch(explain);
  const made = await multipart({ name: title, parents: [folder], mimeType: 'application/vnd.google-apps.spreadsheet' }, XLSX_MIME, buildWorkbook(parsed.book));
  await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: { wmsPoolSheetId: made.id }, create: { id: 'singleton', wmsPoolSheetId: made.id } });
  forgetBook();
  return made.id;
}

/** One upload (plan, invoice, e-way bill, GRN) into the warehouse folder. Returns its Drive id. */
export async function saveDocument(name: string, mimeType: string, body: Buffer, shipmentNo: string): Promise<string> {
  const folder = await ensureFolder(await ensureFolder('root', POOL_FOLDER), 'Shipment documents').catch(explain);
  return (await multipart({ name: `${shipmentNo} - ${name}`, parents: [folder], copyRequiresWriterPermission: true, writersCanShare: false }, mimeType, body)).id;
}
