/**
 * A deal whose meeting is over and that has no proposal yet gets one task, "Send proposal to <brand>", for the person
 * looking after the deal (rules in proposalDue.ts). One task per deal, ever: the note kept on the deal (ref
 * "ptask:<task id>") says which. An open proposal task that already names the brand is used instead of a second one.
 * When that task is marked done, the sales scan moves the deal to Proposal.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { generateHumanId } from '@/lib/taskIds';
import { dueFor } from '@/lib/taskTimelineServer';
import { istDayKey } from '@/lib/recurringSchedule';
import { brandKey } from './leadCapture';
import { brandInText, brandNamedIn } from './salesSignals';
import { isTaskNote, proposalDueSince, taskIdOf } from './proposalDue';

/** Backbone's own bucket in the client list: sales work belongs to no client yet. */
const INTERNAL_CLIENT = 'cmxeojta60001v90ytg3bicol';
const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };
/** A meeting older than this is a stale deal, not a proposal someone forgot yesterday: it stays on the Dashboard only. */
const MAX_AGE_DAYS = 30;
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export interface ProposalTask { brand: string; humanId: string; isNew: boolean }

/** Deals → the task that sends their proposal: which task belongs to which deal. */
export async function proposalTaskLeads(): Promise<Map<string, string>> {
  const notes = await prisma.leadActivity.findMany({ where: { ref: { startsWith: 'ptask:' } }, select: { leadId: true, ref: true } });
  return new Map(notes.map((n) => [taskIdOf(n.ref!), n.leadId]));
}

export async function makeProposalTasks(owner: string, now: Date = new Date()): Promise<ProposalTask[]> {
  const today = istDayKey(now), oldest = istDayKey(new Date(+now - MAX_AGE_DAYS * 86_400_000));
  const leads = await prisma.lead.findMany({
    where: { stage: { in: ['NEW', 'CONTACTED', 'MEETING'] } },
    select: { id: true, name: true, company: true, stage: true, stageChangedAt: true, ownerId: true, activities: { select: { kind: true, ref: true, text: true, createdAt: true } } },
  });
  const due = leads.filter((l) => !l.activities.some(isTaskNote))
    .map((l) => ({ l, since: proposalDueSince(l, l.activities, today) }))
    .filter((x): x is { l: (typeof leads)[number]; since: string } => !!x.since && x.since >= oldest);
  if (!due.length) return [];

  const [open, admins] = await Promise.all([
    prisma.task.findMany({ where: { ...LIVE, title: { contains: 'proposal', mode: 'insensitive' }, status: { in: ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW'] } }, select: { id: true, humanId: true, title: true } }),
    prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } }),
  ]);
  const out: ProposalTask[] = [];
  for (const { l, since } of due) {
    const brand = l.company || l.name;
    const assignee = l.ownerId && admins.some((a) => a.id === l.ownerId) ? l.ownerId : owner;
    const there = open.find((t) => brandNamedIn(t.title, [brand]) || brandKey(brandInText(t.title)) === brandKey(brand));
    if (there) {
      await prisma.leadActivity.create({ data: { leadId: l.id, kind: 'NOTE', ref: `ptask:${there.id}`, text: `The proposal is on the task list as ${there.humanId} "${there.title}".`, createdById: owner } });
      out.push({ brand, humanId: there.humanId, isNew: false });
      continue;
    }
    const title = `Send proposal to ${brand}`.slice(0, 200);
    const description = `${brand} is in the sales funnel at ${l.stage === 'MEETING' ? 'Meeting' : 'an early stage'}: the meeting was on ${nice(since)} and no proposal has gone out yet.\n\nSend it with info@backboneindia.com in copy, so Desk moves the deal to Proposal by itself. Marking this task done does the same.\n\nMade by Desk from the sales funnel. If no proposal is needed, delete it and mark the deal Lost.`;
    let task: { id: string; humanId: string } | undefined;
    for (let attempt = 1; attempt <= 5 && !task; attempt++) {
      try {
        task = await prisma.task.create({
          data: { humanId: await generateHumanId(null), title, description, status: 'TO_DO', priority: 'P1', clientId: INTERNAL_CLIENT, assigneeId: assignee, reporterId: owner, dueDate: await dueFor(title, now), estimatedMinutes: 60, itemType: 'TASK' },
          select: { id: true, humanId: true },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
      }
    }
    if (!task) continue;
    await createTaskHistory({ taskId: task.id, actorId: owner, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', source: 'SALES_FUNNEL', leadId: l.id } }, prisma);
    await prisma.leadActivity.create({ data: { leadId: l.id, kind: 'NOTE', ref: `ptask:${task.id}`, text: `Task ${task.humanId} made: send the proposal to ${brand}.`, createdById: owner } });
    await createNotification(assignee, 'TASK_ASSIGNED', `Proposal to send: ${brand}`, `${task.humanId} is on your task list. You met on ${nice(since)}.`, `/tasks?task=${task.id}`);
    out.push({ brand, humanId: task.humanId, isNew: true });
  }
  return out;
}
