import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getStore, loadRecord, saveRecord, fyFolder } from '@/lib/finance/store';
import { contentMatchesType, safeFileName } from '@/lib/fileSafety';

/**
 * The money ledger. Every entry is a JSON file on Google Drive (the real record, with its receipts beside it), and a
 * small row in the database (the index the dashboard reads). Save order is always Drive first, then the database, so
 * the database can never hold something Drive does not, and it can be rebuilt from the Drive files.
 */
export interface Attachment { name: string; fileId: string; mime: string; size: number }

export interface LedgerData {
  date:       string;
  direction:  'IN' | 'OUT';
  amount:     number;
  gst?:       number | null;
  category:   string;
  party?:     string | null;
  note?:      string | null;
  method?:    string | null;
  source:     'MANUAL' | 'RECURRING' | 'PAYROLL' | 'INVOICE';
  refId?:     string | null;
  attachments?: Attachment[];
  createdById: string;
}

export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

const folderFor = (d: LedgerData['direction']) => (d === 'IN' ? 'Income' : 'Expenses');
const labelFor = (id: string, d: LedgerData) => `${d.date}-${d.category}-${id.slice(0, 6)}`;
const asAttachments = (v: Prisma.JsonValue | null | undefined): Attachment[] => (Array.isArray(v) ? (v as unknown as Attachment[]) : []);

function check(d: Pick<LedgerData, 'date' | 'amount' | 'direction'>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) throw new LedgerError('Use a date like 2026-11-05.');
  if (!(d.amount > 0) || !Number.isFinite(d.amount)) throw new LedgerError('Enter an amount above zero.');
  if (d.direction !== 'IN' && d.direction !== 'OUT') throw new LedgerError('Choose money in or money out.');
}

/** A problem with what was sent (safe to show to the admin). */
export class LedgerError extends Error {}

/** Makes (or, when `id` is given and exists, updates) one entry: file on Drive first, then the index row. */
export async function saveLedgerEntry(input: Omit<LedgerData, 'attachments'> & { attachments?: Attachment[] }, id: string = randomUUID()) {
  check(input);
  const existing = await prisma.ledgerEntry.findUnique({ where: { id } });
  const attachments = input.attachments ?? asAttachments(existing?.attachments);
  const data: LedgerData = { ...input, attachments };

  const fileId = await saveRecord({ type: 'LEDGER', id, day: data.date, folder: folderFor(data.direction), data, replaceId: existing?.fileId, label: labelFor(id, data) });
  const row = {
    date: data.date, direction: data.direction, amount: data.amount, gst: data.gst ?? null, category: data.category, party: data.party ?? null,
    note: data.note ?? null, method: data.method ?? null, source: data.source, refId: data.refId ?? null, fileId, attachments: attachments as unknown as Prisma.InputJsonValue,
  };
  try {
    return existing
      ? await prisma.ledgerEntry.update({ where: { id }, data: row })
      : await prisma.ledgerEntry.create({ data: { id, ...row, createdById: data.createdById } });
  } catch (e) {
    if (!existing) await getStore().remove(fileId).catch(() => {}); // do not leave a file with no index row
    throw e;
  }
}

export async function updateLedgerEntry(id: string, patch: Partial<Omit<LedgerData, 'attachments' | 'createdById' | 'source'>>) {
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) throw new LedgerError('That entry was not found.');
  return saveLedgerEntry({
    date: patch.date ?? row.date, direction: (patch.direction ?? row.direction) as 'IN' | 'OUT', amount: patch.amount ?? row.amount,
    gst: patch.gst === undefined ? row.gst : patch.gst, category: patch.category ?? row.category, party: patch.party === undefined ? row.party : patch.party,
    note: patch.note === undefined ? row.note : patch.note, method: patch.method === undefined ? row.method : patch.method,
    source: row.source as LedgerData['source'], refId: row.refId, createdById: row.createdById,
  }, id);
}

/** Moves the entry's file and receipts to the Drive bin, then removes the index row. */
export async function deleteLedgerEntry(id: string) {
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) return false;
  const store = getStore();
  for (const a of asAttachments(row.attachments)) await store.remove(a.fileId).catch(() => {});
  if (row.fileId) await store.remove(row.fileId); // if this fails the row stays, so nothing is half deleted
  await prisma.ledgerEntry.delete({ where: { id } });
  return true;
}

/** Adds a receipt (PDF or image) to an entry; the file goes to Drive and only its id is kept. */
export async function addReceipt(id: string, file: { name: string; mime: string; body: Buffer }) {
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) throw new LedgerError('That entry was not found.');
  if (!RECEIPT_TYPES.includes(file.mime) || !contentMatchesType(file.body, file.mime)) throw new LedgerError('Attach a PDF, JPG, PNG or WebP file.');
  if (file.body.length > MAX_RECEIPT_BYTES) throw new LedgerError('That file is larger than 8 MB.');
  const current = asAttachments(row.attachments);
  if (current.length >= 10) throw new LedgerError('An entry can have up to 10 files.');

  const stored = await getStore().save([fyFolder(row.date), 'Receipts'], `${id.slice(0, 8)}-${safeFileName(file.name, 'receipt')}`, file.mime, file.body);
  const attachments = [...current, { name: safeFileName(file.name, 'receipt'), fileId: stored.id, mime: file.mime, size: file.body.length }];
  return saveLedgerEntry({
    date: row.date, direction: row.direction as 'IN' | 'OUT', amount: row.amount, gst: row.gst, category: row.category, party: row.party, note: row.note,
    method: row.method, source: row.source as LedgerData['source'], refId: row.refId, createdById: row.createdById, attachments,
  }, id);
}

export async function removeReceipt(id: string, fileId: string) {
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) throw new LedgerError('That entry was not found.');
  const current = asAttachments(row.attachments);
  if (!current.some((a) => a.fileId === fileId)) throw new LedgerError('That file is not on this entry.');
  await getStore().remove(fileId);
  return saveLedgerEntry({
    date: row.date, direction: row.direction as 'IN' | 'OUT', amount: row.amount, gst: row.gst, category: row.category, party: row.party, note: row.note,
    method: row.method, source: row.source as LedgerData['source'], refId: row.refId, createdById: row.createdById, attachments: current.filter((a) => a.fileId !== fileId),
  }, id);
}

/** Does this entry own that file (its record or one of its receipts)? The download route checks this first. */
export async function entryOwnsFile(id: string, fileId: string): Promise<{ name: string; mime: string } | null> {
  const row = await prisma.ledgerEntry.findUnique({ where: { id } });
  if (!row) return null;
  if (row.fileId === fileId) return { name: `${row.date}-${row.category}.json`, mime: 'application/json' };
  const a = asAttachments(row.attachments).find((x) => x.fileId === fileId);
  return a ? { name: a.name, mime: a.mime } : null;
}

/** Rebuilds the index rows from the files on Drive (after a database loss). Returns how many entries were restored. */
export async function rebuildLedgerIndex(): Promise<number> {
  const store = getStore();
  let restored = 0;
  // financial years that exist, newest first: look at this year and the previous five
  const now = new Date();
  const fy0 = now.getUTCMonth() + 1 >= 4 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  for (let k = 0; k < 6; k++) {
    const y = fy0 - k;
    for (const folder of ['Expenses', 'Income']) {
      for (const f of await store.list([`${y}-${String((y + 1) % 100).padStart(2, '0')}`, folder]).catch(() => [])) {
        if (!f.name.endsWith('.json')) continue;
        const rec = await loadRecord<LedgerData>(f.id).catch(() => null);
        if (!rec || rec.type !== 'LEDGER') continue;
        if (await prisma.ledgerEntry.findUnique({ where: { id: rec.id }, select: { id: true } })) continue;
        const d = rec.data;
        await prisma.ledgerEntry.create({ data: {
          id: rec.id, date: d.date, direction: d.direction, amount: d.amount, gst: d.gst ?? null, category: d.category, party: d.party ?? null, note: d.note ?? null,
          method: d.method ?? null, source: d.source, refId: d.refId ?? null, fileId: f.id, attachments: (d.attachments ?? []) as unknown as Prisma.InputJsonValue, createdById: d.createdById,
        } });
        restored++;
      }
    }
  }
  return restored;
}
