/**
 * Pulls every member's Fathom meetings into Meetings (MOM). Each person connects their own Fathom key in Settings →
 * Calendar & meetings; Desk reads them four times a day (/api/cron/fathom) or when they press "Pull now".
 */
import { Prisma } from '@prisma/client';
import { dueFor } from '@/lib/taskTimelineServer';
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { generateHumanId } from '@/lib/taskIds';
import { FathomError, fathomMeetings, toMeetingInput } from '@/lib/fathom';
import { ingestMeetings } from '@/lib/meetingIngest';

const DAY = 86_400_000;
/** The first pull goes back this far. */
const FIRST_DAYS = 14;
/** Each pull looks back over the last days again: a summary can arrive after the meeting. */
const OVERLAP_DAYS = 2;
/** Action points of older meetings are kept in the minutes but do not become tasks. */
const TASK_DAYS = 3;

export interface FathomLink { apiKey: string; connectedAt: string; lastPullAt?: string | null; lastError?: string | null }
const asLink = (v: unknown) => (v && typeof v === 'object' && (v as FathomLink).apiKey ? (v as FathomLink) : null);

export async function fathomLink(userId: string): Promise<FathomLink | null> {
  return asLink((await prisma.user.findUnique({ where: { id: userId }, select: { fathomLink: true } }))?.fathomLink);
}
const save = (userId: string, link: FathomLink) => prisma.user.update({ where: { id: userId }, data: { fathomLink: link as object } });
export const connectFathom = (userId: string, key: string) => save(userId, { apiKey: encryptToken(key), connectedAt: new Date().toISOString() });
export const disconnectFathom = (userId: string) => prisma.user.update({ where: { id: userId }, data: { fathomLink: null } });

export interface PullResult { found: number; added: number; tasks: number; otherAccounts: number }

async function makeTask(t: Awaited<ReturnType<typeof ingestMeetings>>[number]['tasksToMake'][number], reporterId: string): Promise<boolean> {
  if (await prisma.task.findFirst({ where: { momId: t.momId }, select: { id: true } })) return false;
  const due = await dueFor(t.title);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const task = await prisma.task.create({
        data: {
          humanId: await generateHumanId(null), title: t.title, description: t.description, status: 'TO_DO', priority: 'P2', clientId: t.clientId, assigneeId: t.assigneeId,
          reporterId, dueDate: due, estimatedMinutes: t.estimatedMinutes, itemType: 'TASK', isPrivate: t.isPrivate, momId: t.momId,
        }, select: { id: true },
      });
      await createTaskHistory({ taskId: task.id, actorId: reporterId, action: 'TASK_CREATED', metadata: { title: t.title, itemType: 'TASK', source: 'FATHOM', ref: t.momId } }, prisma);
      if (t.assigneeId !== reporterId) await createNotification(t.assigneeId, 'TASK_ASSIGNED', 'New task from a meeting', t.title, `/tasks?task=${task.id}`);
      return true;
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
    }
  }
  return false;
}

/** Pulls one person's meetings. A problem is kept on their link, so Settings can show it, and thrown. */
export async function pullFathom(userId: string): Promise<PullResult> {
  const link = await fathomLink(userId);
  if (!link) throw new FathomError('Connect your Fathom first.', 'bad_key');
  const started = new Date();
  try {
    let key: string;
    try { key = decryptToken(link.apiKey); } catch { throw new FathomError('The saved key cannot be read. Paste it again.', 'bad_key'); }
    const staff = (await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, email: true } })).map((s) => ({ ...s, email: s.email ?? '' })).filter((s) => s.email);
    const since = new Date(link.lastPullAt ? +new Date(link.lastPullAt) - OVERLAP_DAYS * DAY : +started - FIRST_DAYS * DAY);
    const found = await fathomMeetings(key, since);
    const out: PullResult = { found: found.length, added: 0, tasks: 0, otherAccounts: 0 };
    for (const f of found) {
      const m = toMeetingInput(f, staff);
      if (!m) { out.otherAccounts++; continue; }
      const reporter = m.recordedById ?? userId;
      for (const r of await ingestMeetings([m], reporter)) {
        if (r.isNew) out.added++;
        if (m.startAt && +started - +new Date(m.startAt) > TASK_DAYS * DAY) continue;
        for (const t of r.tasksToMake) if (await makeTask(t, reporter)) out.tasks++;
      }
    }
    await save(userId, { ...link, lastPullAt: started.toISOString(), lastError: null });
    return out;
  } catch (e) {
    const msg = e instanceof FathomError ? e.message : 'Desk could not finish the last pull. It will try again.';
    await save(userId, { ...link, lastError: msg }).catch(() => undefined);
    throw e;
  }
}

/** Everyone who is connected, longest-waiting first, until the time is used up. */
export async function pullAllFathom(budgetMs: number) {
  const end = Date.now() + budgetMs;
  const people = (await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, fathomLink: true } }))
    .map((u) => ({ id: u.id, name: u.name, link: asLink(u.fathomLink) })).filter((u) => u.link)
    .sort((a, b) => (a.link!.lastPullAt ?? '').localeCompare(b.link!.lastPullAt ?? ''));
  const done: ({ name: string } & Partial<PullResult> & { error?: string })[] = [];
  for (const p of people) {
    if (Date.now() > end) break;
    try { done.push({ name: p.name, ...(await pullFathom(p.id)) }); }
    catch (e) { console.error('[fathom]', p.id, (e as Error).message); done.push({ name: p.name, error: e instanceof FathomError ? e.message : 'failed' }); }
  }
  return { connected: people.length, pulled: done.length, people: done };
}
