import { gzipSync } from 'zlib';
import { prisma } from '@/lib/prisma';
import { deleteFile, driveSetup, listFolder, uploadFile } from '@/lib/google/drive';

// A full copy of the database, saved to your Google Drive once a week (and whenever an admin asks).
// Why: the free database tier has no automatic backups, so without this a deleted record is gone for good.
//
// What is left out on purpose: sign-in tokens and login counters. They can be re-issued, and keeping them
// out of a file that sits in Drive makes that file less dangerous if it ever leaks.

export const BACKUP_PREFIX = 'deepimpression-backup-';
export const KEEP_BACKUPS = 12;
const SKIP = new Set(['ApiToken', 'OAuthRefreshToken', 'OAuthAuthorizationCode', 'LoginAttempt', 'SlackPostLog']);
const PAGE = 500;

type Doc = Record<string, unknown>;

async function dumpCollection(name: string): Promise<Doc[]> {
  const out: Doc[] = [];
  let last: unknown = undefined;
  for (let guard = 0; guard < 2000; guard++) {
    const r = await prisma.$runCommandRaw({
      find: name, filter: last === undefined ? {} : { _id: { $gt: last } }, sort: { _id: 1 }, limit: PAGE,
    }) as { cursor?: { firstBatch?: Doc[] } };
    const batch = r.cursor?.firstBatch ?? [];
    out.push(...batch);
    if (batch.length < PAGE) break;
    last = batch[batch.length - 1]._id;
  }
  return out;
}

export interface BackupResult { name: string; bytes: number; collections: number; documents: number; removedOld: number }

export const istDate = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Builds the backup, saves it to Drive, and removes backups older than the newest 12. */
export async function createBackup(now = new Date()): Promise<BackupResult> {
  const setup = await driveSetup();
  const folder = setup?.folders.backups ?? setup?.folders.payslips;
  if (!folder) throw new Error('Google Drive is not connected, so there is nowhere to save the backup.');

  const listed = await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true }) as { cursor: { firstBatch: { name: string }[] } };
  const names = listed.cursor.firstBatch.map((c) => c.name).filter((n) => !n.startsWith('system.') && !SKIP.has(n)).sort();

  const data: Record<string, Doc[]> = {};
  let documents = 0;
  for (const n of names) { data[n] = await dumpCollection(n); documents += data[n].length; }

  const file = gzipSync(Buffer.from(JSON.stringify({ app: 'deep-impression-portal', format: 1, createdAt: now.toISOString(), skipped: [...SKIP], collections: data })));
  const name = `${BACKUP_PREFIX}${istDate(now)}.json.gz`;
  await uploadFile({ name, mimeType: 'application/gzip', body: file, folderId: folder });

  // keep the newest KEEP_BACKUPS, remove the rest
  const all = await listFolder(folder, BACKUP_PREFIX);
  const old = all.slice(KEEP_BACKUPS);
  for (const f of old) await deleteFile(f.id).catch(() => {});
  return { name, bytes: file.length, collections: names.length, documents, removedOld: old.length };
}

/** The Sunday run from the daily job: at most one scheduled backup per day. */
export async function runWeeklyBackup(now = new Date()): Promise<{ ran: boolean; reason?: string; result?: BackupResult }> {
  const setup = await driveSetup();
  if (!(setup?.folders.backups ?? setup?.folders.payslips)) return { ran: false, reason: 'Google Drive is not connected' };
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  if (ist.getUTCDay() !== 0) return { ran: false, reason: 'not Sunday' };

  const key = `backup:${istDate(now)}`;
  try { await prisma.slackPostLog.create({ data: { key } }); } catch { return { ran: false, reason: 'already done today' }; }
  try {
    const result = await createBackup(now);
    console.log(`[backup] saved ${result.name}: ${result.documents} documents in ${result.collections} collections`);
    return { ran: true, result };
  } catch (e) {
    await prisma.slackPostLog.delete({ where: { key } }).catch(() => {}); // let a retry run
    console.error('[backup] failed:', (e as Error).message);
    return { ran: false, reason: (e as Error).message };
  }
}
