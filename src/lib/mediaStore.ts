import { promises as fs } from 'fs';
import path from 'path';
import { accessToken, driveSetup, ensureFolder, trashFile, DriveError } from '@/lib/google/drive';
import { contentRange } from '@/lib/taskMedia';

// Where pasted screenshots and videos live. In production: the company Google Drive (a "Task media" folder inside the
// Finance folder), so nothing is public. Files are never linked directly: people see them through /api/media/<id>,
// which checks they may see the task first. On a developer's computer with no Drive connected, a local folder is used.

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export interface MediaStore {
  kind: 'drive' | 'dev';
  /** Starts an upload and returns a private reference to continue it (never sent to the browser). */
  begin(meta: { name: string; mimeType: string; size: number }): Promise<string>;
  /** Adds one piece. `done` is true once the last piece has arrived, with the stored file's id. */
  append(session: string, chunk: Buffer, start: number, total: number): Promise<{ done: false } | { done: true; fileId: string }>;
  /** The stored bytes as a response (supports a Range header so videos can be scrubbed). */
  open(fileId: string, range: string | null): Promise<Response>;
  remove(fileId: string): Promise<void>;
}

export class MediaStoreError extends Error {
  constructor(message: string, public status = 500) { super(message); this.name = 'MediaStoreError'; }
}

// ── Google Drive ───────────────────────────────────────────────────────────────

class DriveMediaStore implements MediaStore {
  kind = 'drive' as const;

  async begin(meta: { name: string; mimeType: string; size: number }) {
    const setup = await driveSetup();
    const root = setup?.folders.finance ?? setup?.folders.payslips ?? setup?.folders.backups;
    if (!root) throw new MediaStoreError('Google Drive has no folder to put files in yet. An admin needs to press "Connect Google Drive" in Settings.', 503);
    const month = new Date().toISOString().slice(0, 7);
    const folder = await ensureFolder(await ensureFolder(root, 'Task media'), month);
    const token = await accessToken();
    const res = await fetch(`${UPLOAD}/files?uploadType=resumable&supportsAllDrives=true&fields=id`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': meta.mimeType, 'X-Upload-Content-Length': String(meta.size),
      },
      body: JSON.stringify({ name: meta.name, parents: [folder], mimeType: meta.mimeType }),
      signal: AbortSignal.timeout(20_000),
    });
    const session = res.headers.get('location');
    if (!res.ok || !session) throw new MediaStoreError(`Google Drive would not start the upload (${res.status}).`, 502);
    return session;
  }

  async append(session: string, chunk: Buffer, start: number, total: number) {
    const res = await fetch(session, {
      method: 'PUT',
      headers: { 'Content-Length': String(chunk.length), 'Content-Range': contentRange(start, chunk.length, total) },
      body: new Uint8Array(chunk),
      signal: AbortSignal.timeout(50_000),
    });
    if (res.status === 308) return { done: false as const };
    if (res.ok) {
      const j = await res.json().catch(() => ({})) as { id?: string };
      if (!j.id) throw new MediaStoreError('Google Drive finished the upload but did not return the file.', 502);
      return { done: true as const, fileId: j.id };
    }
    throw new MediaStoreError(`Google Drive stopped the upload (${res.status}).`, 502);
  }

  async open(fileId: string, range: string | null) {
    const token = await accessToken();
    const res = await fetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}`, ...(range ? { Range: range } : {}) },
      signal: AbortSignal.timeout(50_000),
    });
    if (res.status === 404) throw new MediaStoreError('That file is no longer in Google Drive.', 404);
    if (!res.ok && res.status !== 206) throw new MediaStoreError(`Google Drive would not give the file (${res.status}).`, 502);
    return res;
  }

  async remove(fileId: string) {
    try { await trashFile(fileId); } catch (e) { if (!(e instanceof DriveError)) throw e; }
  }
}

// ── A folder on the developer's computer (never used in production) ──────────

const DEV_DIR = path.join(process.cwd(), '.dev-media');
const devAllowed = () => process.env.NODE_ENV !== 'production' && !process.env.VERCEL;

class DevMediaStore implements MediaStore {
  kind = 'dev' as const;
  async begin(_meta: { name: string; mimeType: string; size: number }) {
    await fs.mkdir(DEV_DIR, { recursive: true });
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await fs.writeFile(path.join(DEV_DIR, name), Buffer.alloc(0));
    return name;
  }
  async append(session: string, chunk: Buffer, start: number, total: number) {
    const file = path.join(DEV_DIR, path.basename(session));
    const have = (await fs.stat(file)).size;
    if (have !== start) throw new MediaStoreError('Out of order piece.', 409);
    await fs.appendFile(file, chunk);
    return start + chunk.length >= total ? { done: true as const, fileId: path.basename(session) } : { done: false as const };
  }
  async open(fileId: string, range: string | null) {
    const file = path.join(DEV_DIR, path.basename(fileId));
    let buf: Buffer;
    try { buf = await fs.readFile(file); } catch { throw new MediaStoreError('That file is missing.', 404); }
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
      if (start > end || start >= buf.length) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${buf.length}` } });
      return new Response(new Uint8Array(buf.subarray(start, end + 1)), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': String(end - start + 1) } });
    }
    return new Response(new Uint8Array(buf), { status: 200, headers: { 'Content-Length': String(buf.length) } });
  }
  async remove(fileId: string) { await fs.rm(path.join(DEV_DIR, path.basename(fileId)), { force: true }); }
}

/** The store to upload to right now, or null when none is set up. */
export async function getMediaStore(): Promise<MediaStore | null> {
  if (await driveSetup()) return new DriveMediaStore();
  return devAllowed() ? new DevMediaStore() : null;
}

/** The store a saved file belongs to (so old files keep opening if the setup changes). */
export function storeFor(kind: string | null | undefined): MediaStore | null {
  if (kind === 'drive') return new DriveMediaStore();
  if (kind === 'dev' && devAllowed()) return new DevMediaStore();
  return null;
}

export const NO_STORAGE_MESSAGE = 'File storage is not connected. An admin needs to press "Connect Google Drive" in Settings.';
