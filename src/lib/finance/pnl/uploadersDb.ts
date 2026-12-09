import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { istDayKey } from '@/lib/recurringSchedule';
import { isMonday, kindsOf, reminderFor, type UploadKind } from './uploaders';

export interface LastUpload { fileName: string; from: string | null; to: string | null; account: string | null; by: string; at: string }

/** The newest upload of each kind, and the last date each one reaches. */
export async function lastUploads(kinds: UploadKind[]) {
  const last: Partial<Record<UploadKind, LastUpload | null>> = {};
  const through: Partial<Record<UploadKind, string | null>> = {};
  for (const kind of kinds) {
    const [newest, furthest] = await Promise.all([
      prisma.finUpload.findFirst({ where: { kind }, orderBy: { createdAt: 'desc' } }),
      prisma.finUpload.findFirst({ where: { kind, to: { not: null } }, orderBy: { to: 'desc' }, select: { to: true } }),
    ]);
    last[kind] = newest ? { fileName: newest.fileName, from: newest.from, to: newest.to, account: newest.account, by: newest.uploadedByName, at: newest.createdAt.toISOString() } : null;
    through[kind] = furthest?.to ?? null;
  }
  return { last, through };
}

/** Sends the Monday reminder to everyone ticked for a weekly upload. Safe to call twice: once a day per person. */
export async function sendUploadReminders(opts: { force?: boolean } = {}) {
  const today = istDayKey();
  if (!opts.force && !isMonday(today)) return { sent: 0, reason: 'Not a Monday (India time).' };
  const people = await prisma.user.findMany({ where: { isActive: true, finUploads: { isEmpty: false } }, select: { id: true, name: true, finUploads: true } });
  if (!people.length) return { sent: 0, reason: 'Nobody is ticked for a weekly upload.' };
  const { through } = await lastUploads(['TALLY', 'BANK']);
  const since = new Date(Date.now() - 20 * 3600e3);
  let sent = 0;
  for (const p of people) {
    const msg = reminderFor(kindsOf(p.finUploads), through);
    if (!msg) continue;
    const already = await prisma.notification.findFirst({ where: { userId: p.id, type: 'SYSTEM', title: { startsWith: 'Monday upload' }, createdAt: { gte: since } }, select: { id: true } });
    if (already) continue;
    await createNotification(p.id, 'SYSTEM', msg.title, msg.body, '/dashboard#weekly-uploads');
    sent++;
  }
  return { sent, reason: null as string | null };
}
