import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
vi.mock('@/lib/google/driveLink', () => ({ loadLink: async () => null }));
import { DevStore, DriveStore, fyFolder, saveRecord, loadRecord, setStoreForTests } from './store';

// A tiny pretend Google Drive, so the real Drive code can be exercised without Google.
interface F { id: string; name: string; parents: string[]; mimeType: string; trashed: boolean; content: Buffer }
function fakeDrive() {
  const files = new Map<string, F>();
  let n = 0;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  files.set('ROOT', { id: 'ROOT', name: 'Finance', parents: [], mimeType: 'application/vnd.google-apps.folder', trashed: false, content: Buffer.alloc(0) });
  const handler = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.hostname === 'oauth2.googleapis.com') return json({ access_token: 'tok', expires_in: 3600 });
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    if (auth !== 'Bearer tok') return json({ error: { message: 'no token' } }, 401);

    const p = url.pathname;
    if (method === 'GET' && p === '/drive/v3/files') {
      const q = url.searchParams.get('q') ?? '';
      const parent = /'([^']+)' in parents/.exec(q)?.[1];
      const name = /name = '((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\'/g, "'");
      const folderOnly = q.includes("mimeType = 'application/vnd.google-apps.folder'");
      const out = [...files.values()].filter((f) => f.parents.includes(parent!) && !f.trashed && (!name || f.name === name) && (!folderOnly || f.mimeType.endsWith('folder')));
      return json({ files: out.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType })) });
    }
    if (method === 'POST' && p === '/drive/v3/files') {
      const b = JSON.parse(String(init!.body));
      const id = `F${++n}`; files.set(id, { id, name: b.name, parents: b.parents, mimeType: b.mimeType, trashed: false, content: Buffer.alloc(0) });
      return json({ id });
    }
    if (method === 'POST' && p === '/upload/drive/v3/files') {
      const body = Buffer.from(init!.body as Uint8Array).toString('latin1');
      const parts = body.split(/--di[0-9a-z]+/).filter((x) => x.includes('Content-Type'));
      const meta = JSON.parse(parts[0].split('\r\n\r\n')[1].replace(/\r\n$/, ''));
      const content = Buffer.from(parts[1].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1');
      const id = `F${++n}`; files.set(id, { id, name: meta.name, parents: meta.parents, mimeType: meta.mimeType, trashed: false, content });
      return json({ id, name: meta.name });
    }
    const m = /^\/(upload\/)?drive\/v3\/files\/([^/]+)$/.exec(p);
    if (m) {
      const f = files.get(m[2]);
      if (!f) return json({ error: { message: 'not found' } }, 404);
      if (method === 'GET') return new Response(new Uint8Array(f.content), { status: 200 });
      if (method === 'PATCH' && m[1]) { f.content = Buffer.from(init!.body as Uint8Array); return json({ id: f.id }); }
      if (method === 'PATCH') { f.trashed = JSON.parse(String(init!.body)).trashed === true; return json({ id: f.id }); }
    }
    return json({ error: { message: `unhandled ${method} ${p}` } }, 500);
  };
  return { files, handler };
}

describe('the Drive store (against a pretend Drive)', () => {
  let drive: ReturnType<typeof fakeDrive>;
  beforeEach(() => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });
    process.env.FINANCE_DRIVE_FOLDER_ID = 'ROOT';
    drive = fakeDrive();
    vi.stubGlobal('fetch', drive.handler);
    setStoreForTests(new DriveStore());
  });
  afterEach(() => { vi.unstubAllGlobals(); setStoreForTests(null); delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON; delete process.env.FINANCE_DRIVE_FOLDER_ID; });

  it('says what is missing before anything is saved', async () => {
    delete process.env.FINANCE_DRIVE_FOLDER_ID;
    expect(await new DriveStore().ready()).toMatchObject({ ok: false });
    expect((await new DriveStore().ready()).reason).toContain('FINANCE_DRIVE_FOLDER_ID');
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    expect((await new DriveStore().ready()).reason).toContain('not connected');
  });

  it('puts a record in Finance / 2026-27 / Expenses, making the folders once', async () => {
    const id1 = await saveRecord({ type: 'LEDGER', id: 'a1', day: '2026-10-30', folder: 'Expenses', data: { amount: 5 } });
    const id2 = await saveRecord({ type: 'LEDGER', id: 'a2', day: '2026-11-02', folder: 'Expenses', data: { amount: 6 } });
    const folders = [...drive.files.values()].filter((f) => f.mimeType.endsWith('folder') && f.id !== 'ROOT');
    expect(folders.map((f) => f.name).sort()).toEqual(['2026-27', 'Expenses']); // reused, not duplicated
    const f1 = drive.files.get(id1)!;
    expect(f1.name).toBe('a1.json');
    expect(drive.files.get(f1.parents[0])!.name).toBe('Expenses');
    expect(id1).not.toBe(id2);
    expect((await loadRecord<{ amount: number }>(id1)).data.amount).toBe(5);
  });

  it('replaces a record in place, lists a folder, and bins a file instead of erasing it', async () => {
    const id = await saveRecord({ type: 'LEDGER', id: 'b1', day: '2027-02-10', folder: 'Income', data: { amount: 1 } });
    const again = await saveRecord({ type: 'LEDGER', id: 'b1', day: '2027-02-10', folder: 'Income', data: { amount: 2 }, replaceId: id });
    expect(again).toBe(id);
    expect((await loadRecord<{ amount: number }>(id)).data.amount).toBe(2);
    const store = new DriveStore();
    expect((await store.list(['2026-27', 'Income'])).map((f) => f.name)).toEqual(['b1.json']); // Feb 2027 is still the 2026-27 year
    await store.remove(id);
    expect(drive.files.get(id)!.trashed).toBe(true);
    expect(await store.list(['2026-27', 'Income'])).toEqual([]);
  });

  it('keeps binary files intact', async () => {
    const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x00, 0xff, 0xfe, 0x80, 0x0d, 0x0a]);
    const f = await new DriveStore().save(['2026-27', 'Receipts'], 'r.pdf', 'application/pdf', bytes);
    expect(Buffer.compare(await new DriveStore().read(f.id), bytes)).toBe(0);
  });
});

describe('the local test store', () => {
  it('works like Drive, refuses paths that escape its folder, and never runs in production', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dev-store-'));
    try {
      const s = new DevStore(dir);
      const f = await s.save(['2026-27', 'Quotes'], 'q1.json', 'application/json', Buffer.from('{"a":1}'));
      expect((await s.read(f.id)).toString()).toBe('{"a":1}');
      expect((await s.list(['2026-27', 'Quotes'])).map((x) => x.name)).toEqual(['q1.json']);
      await expect(s.read(`dev:${Buffer.from('../../etc/passwd').toString('base64url')}`)).rejects.toThrow();
      await s.remove(f.id);
      expect(await s.list(['2026-27', 'Quotes'])).toEqual([]);
      const prev = process.env.NODE_ENV;
      Object.assign(process.env, { NODE_ENV: 'production' });
      expect((await new DevStore(dir).ready()).ok).toBe(false);
      Object.assign(process.env, { NODE_ENV: prev });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('names the financial year folder April to March', () => {
    expect(fyFolder('2026-03-31')).toBe('2025-26');
    expect(fyFolder('2026-04-01')).toBe('2026-27');
    expect(fyFolder('2027-03-15')).toBe('2026-27');
  });
});
