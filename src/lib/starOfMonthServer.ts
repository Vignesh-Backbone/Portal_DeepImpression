/** Reads a month's figures for the Star of the Month (rules: starOfMonth.ts). */
import { prisma } from '@/lib/prisma';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { loadCommandCentre, loadPlans } from '@/lib/commandCentreDrive';
import { RETIRED_BRANDS, planFor, planSheetFor } from '@/lib/kamHome';
import { approvedSheets } from '@/lib/planningServer';
import { istDayKey } from '@/lib/recurringSchedule';
import { FINISHED, finishedAtFrom, isFinished, ownersOf, partDoneOf, type ScoreTask } from '@/lib/taskScore';
import { toInr } from '@/lib/topPerformers';
import { competes, dataPace, monthEnd, monthTasks, scoreStars, type BrandTarget, type StarScore } from '@/lib/starOfMonth';

const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; scores: StarScore[] }>();
export const forgetStars = () => cache.clear();

/** Everyone's points for a month. Throws when the sales figures cannot be read: half a score would be unfair. */
export async function loadStars(month: string, fresh = false): Promise<StarScore[]> {
  const had = cache.get(month);
  if (!fresh && had && Date.now() - had.at < CACHE_MS) return had.scores;
  const today = istDayKey(), from = `${month}-01`, to = monthEnd(month), asOf = today < to ? today : to;
  const start = new Date(`${from}T00:00:00+05:30`), end = new Date(+new Date(`${to}T00:00:00+05:30`) + 86_400_000);
  const [users, rows, wins, own, clients, cc, plans] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, avatarUrl: true, department: true } }),
    prisma.task.findMany({
      where: { deletedAt: { isSet: false }, OR: [{ dueDate: { gte: start, lt: end } }, { status: { in: [...FINISHED] }, updatedAt: { gte: start } }] },
      select: { id: true, status: true, dueDate: true, createdAt: true, updatedAt: true, doneAt: true, closedAt: true, assigneeId: true, participants: { select: { userId: true, kind: true, partDone: true } } },
    }),
    prisma.clientWork.findMany({ where: { status: 'APPROVED', date: { gte: from, lte: to }, kind: { in: ['MONEY_SAVED', 'EXTRA_SALES'] } }, select: { doneById: true, amount: true, currency: true } }),
    prisma.backboneWin.findMany({ where: { removed: false, date: { gte: from, lte: to } }, select: { personId: true } }),
    prisma.client.findMany({ select: { name: true, brands: true, accountLeadId: true } }),
    loadCommandCentre(today, fresh, today > to ? { kind: 'range', from, to } : { kind: 'mtd' }, (slug) => !RETIRED_BRANDS.includes(slug)),
    // a plan the brand approved in Planning is the target; the brand's plan sheet on Drive counts only where there is none
    Promise.all([approvedSheets(month), loadPlans(month, fresh)]).then(([a, p]) => [...a, ...p]),
  ]);
  const ids = rows.map((t) => t.id);
  const history = ids.length ? await prisma.taskHistory.findMany({ where: { taskId: { in: ids }, action: { in: ['STATUS_CHANGED', 'DUE_DATE_CHANGED'] } }, select: { taskId: true, actorId: true, action: true, newRawValue: true, metadata: true, createdAt: true } }) : [];
  const events = new Map<string, { at: Date; status: string }[]>(), owners = new Map(rows.map((t) => [t.id, ownersOf(t)])), moved = new Map<string, number>();
  for (const h of history) {
    if (h.action === 'STATUS_CHANGED') { if (h.newRawValue) events.set(h.taskId, [...(events.get(h.taskId) ?? []), { at: h.createdAt, status: h.newRawValue }]); }
    else if (h.createdAt >= start && h.createdAt < end && !(h.metadata as { source?: string } | null)?.source && owners.get(h.taskId)?.includes(h.actorId)) moved.set(h.actorId, (moved.get(h.actorId) ?? 0) + 1);
  }
  const tasks: ScoreTask[] = rows.map((t) => ({
    id: t.id, status: t.status, dueDate: t.dueDate, createdAt: t.createdAt, ownerIds: owners.get(t.id)!, partDoneIds: partDoneOf(t),
    completedAt: isFinished(t.status) ? finishedAtFrom(events.get(t.id) ?? [], t.doneAt ?? t.closedAt ?? t.updatedAt) : null,
  }));
  const brandsOf = new Map<string, BrandTarget[]>();
  for (const b of cc.brands) {
    const kam = clients.find((c) => slugMatches(b.slug, clientNames(c)))?.accountLeadId;
    if (!kam) continue;
    const plan = planFor(b, planSheetFor(b.slug, plans), asOf);
    brandsOf.set(kam, [...(brandsOf.get(kam) ?? []), { name: b.name, share: plan.share, pace: dataPace(b.lastDate, from, to) }]);
  }
  const scores = scoreStars(users.filter(competes).map((u) => {
    const mine = wins.filter((w) => w.doneById === u.id);
    return {
      id: u.id, name: u.name ?? '', avatarUrl: u.avatarUrl, brands: brandsOf.get(u.id) ?? [], ...monthTasks(tasks, u.id, from, to, today),
      brandWins: mine.length, brandValue: mine.reduce((t, w) => t + toInr(w.amount ?? 0, w.currency), 0), ownWins: own.filter((w) => w.personId === u.id).length, datesMoved: moved.get(u.id) ?? 0,
    };
  }));
  cache.set(month, { at: Date.now(), scores });
  return scores;
}
