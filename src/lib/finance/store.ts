import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  driveSetup, ensureFolder, downloadFile, listChildren, trashFile, updateFileContent, uploadFile,
} from '@/lib/google/drive';

/**
 * Where the finance records live. Google Drive is the real home: every invoice, quote, expense and receipt is a file
 * in a tidy folder tree, and the database only keeps a small index so the dashboard is fast.
 *
 *   Finance / 2026-27 / Invoices | Quotes | Expenses | Receipts | Recurring | Salaries
 *
 * While developing on a computer without Drive, a local folder stands in (never in production).
 */
export interface StoredFile { id: string; name: string }

export interface FinanceStore {
  kind: 'drive' | 'dev' | 'none' | 'auto';
  /** Can we save right now? If not, a plain-words reason. */
  ready(): Promise<{ ok: boolean; reason?: string }>;
  save(folder: string[], name: string, mime: string, body: Buffer, replaceId?: string): Promise<StoredFile>;
  read(fileId: string): Promise<Buffer>;
  remove(fileId: string): Promise<void>;
  list(folder: string[]): Promise<StoredFile[]>;
}

// ── Google Drive ──────────────────────────────────────────────────────────────

export class DriveStore implements FinanceStore {
  kind = 'drive' as const;
  async ready() {
    const d = await driveSetup();
    if (!d) return { ok: false, reason: 'Google Drive is not connected yet. Press "Connect Google Drive" in Settings.' };
    if (!d.folders.finance) return { ok: false, reason: 'Add FINANCE_DRIVE_FOLDER_ID (the id of a "Finance" folder in your Drive) in Vercel, or connect Google Drive in Settings.' };
    return { ok: true };
  }
  private async folderId(parts: string[]) {
    const d = await driveSetup();
    if (!d?.folders.finance) throw new Error('Google Drive is not connected for Finance.');
    let id = d.folders.finance;
    for (const p of parts) id = await ensureFolder(id, p);
    return id;
  }
  async save(folder: string[], name: string, mime: string, body: Buffer, replaceId?: string) {
    if (replaceId) { await updateFileContent(replaceId, mime, body); return { id: replaceId, name }; }
    const f = await uploadFile({ name, mimeType: mime, body, folderId: await this.folderId(folder) });
    return { id: f.id, name: f.name };
  }
  read(fileId: string) { return downloadFile(fileId); }
  async remove(fileId: string) { await trashFile(fileId); }
  async list(folder: string[]) { return (await listChildren(await this.folderId(folder))).filter((f) => f.mimeType !== 'application/vnd.google-apps.folder').map((f) => ({ id: f.id, name: f.name })); }
}

// ── A local folder, for development only ─────────────────────────────────────

const toId = (rel: string) => `dev:${Buffer.from(rel).toString('base64url')}`;
const toRel = (id: string) => (id.startsWith('dev:') ? Buffer.from(id.slice(4), 'base64url').toString('utf8') : '');

export class DevStore implements FinanceStore {
  kind = 'dev' as const;
  constructor(private root = process.env.FINANCE_DEV_DIR || path.join(process.cwd(), '.finance-dev-store')) {}
  async ready() { return process.env.NODE_ENV === 'production' ? { ok: false, reason: 'The local test store is not allowed in production.' } : { ok: true }; }
  private abs(rel: string) {
    const full = path.resolve(this.root, rel);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error('Bad path');
    return full;
  }
  async save(folder: string[], name: string, _mime: string, body: Buffer, replaceId?: string) {
    const rel = replaceId ? toRel(replaceId) : path.join(...folder, name);
    if (!rel) throw new Error('Bad file id');
    const full = this.abs(rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
    return { id: toId(rel), name: path.basename(rel) };
  }
  async read(fileId: string) { return readFile(this.abs(toRel(fileId))); }
  async remove(fileId: string) {
    const rel = toRel(fileId);
    if (!rel) return;
    const full = this.abs(rel);
    const trash = this.abs(path.join('_trash', `${Date.now()}-${path.basename(rel)}`));
    await mkdir(path.dirname(trash), { recursive: true });
    await rename(full, trash).catch(() => rm(full, { force: true }));
  }
  async list(folder: string[]) {
    const dir = this.abs(path.join(...folder));
    const names = await readdir(dir).catch(() => [] as string[]);
    const out: StoredFile[] = [];
    for (const n of names) if ((await stat(path.join(dir, n))).isFile()) out.push({ id: toId(path.join(...folder, n)), name: n });
    return out;
  }
}

class NoStore implements FinanceStore {
  kind = 'none' as const;
  ready() { return new DriveStore().ready(); }
  private async fail(): Promise<never> { throw new Error((await this.ready()).reason ?? 'The finance store is not set up.'); }
  async save(): Promise<StoredFile> { return this.fail(); }
  async read(): Promise<Buffer> { return this.fail(); }
  async remove(): Promise<void> { return this.fail(); }
  async list(): Promise<StoredFile[]> { return this.fail(); }
}

/** Picks the real store at the moment of use: Drive when connected, a local folder in development, otherwise a store that refuses. */
async function resolveStore(): Promise<FinanceStore> {
  const drive = new DriveStore();
  if ((await drive.ready()).ok) return drive;
  if (process.env.NODE_ENV !== 'production') return new DevStore();
  return new NoStore();
}

class AutoStore implements FinanceStore {
  kind = 'auto' as const;
  async ready() { return (await resolveStore()).ready(); }
  async save(folder: string[], name: string, mime: string, body: Buffer, replaceId?: string) { return (await resolveStore()).save(folder, name, mime, body, replaceId); }
  async read(fileId: string) { return (await resolveStore()).read(fileId); }
  async remove(fileId: string) { return (await resolveStore()).remove(fileId); }
  async list(folder: string[]) { return (await resolveStore()).list(folder); }
}

let override: FinanceStore | null = null;
/** For tests: use this store instead of the real one (pass null to go back). */
export const setStoreForTests = (s: FinanceStore | null) => { override = s; };

export const getStore = (): FinanceStore => override ?? new AutoStore();

/** Which store is in use, and whether it can be used right now (for the Finance overview). */
export async function storeStatus(): Promise<{ kind: 'drive' | 'dev' | 'none'; ok: boolean; reason: string | null }> {
  const s = override ?? await resolveStore();
  const r = await s.ready();
  return { kind: s.kind === 'auto' ? 'none' : s.kind, ok: r.ok, reason: r.reason ?? null };
}

// ── Records: one JSON file per thing, in a financial-year folder ─────────────

/** The April-March year a date falls in, as a folder name: 2026-27. */
export function fyFolder(day: string): string {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export interface Envelope<T> { v: 1; type: string; id: string; savedAt: string; data: T }

const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'record';

export async function saveRecord<T>(opts: { type: string; id: string; day: string; folder: string; data: T; replaceId?: string | null; label?: string; /** keep it in Finance/<folder> instead of a year folder (things that last longer than a year, like an EMI) */ topLevel?: boolean }): Promise<string> {
  const store = getStore();
  const env: Envelope<T> = { v: 1, type: opts.type, id: opts.id, savedAt: new Date().toISOString(), data: opts.data };
  const f = await store.save(opts.topLevel ? [opts.folder] : [fyFolder(opts.day), opts.folder], `${safeName(opts.label ?? opts.id)}.json`, 'application/json', Buffer.from(JSON.stringify(env, null, 1)), opts.replaceId ?? undefined);
  return f.id;
}

export async function loadRecord<T>(fileId: string): Promise<Envelope<T>> {
  return JSON.parse((await getStore().read(fileId)).toString('utf8')) as Envelope<T>;
}
