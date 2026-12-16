/** Server side of brand cases: who sees which clients' cases, and the task each case makes for the KAM. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';
import { OPS_TEAM } from '@/lib/clientPortal/preview';
import { generateHumanId } from '@/lib/taskIds';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { caseTaskMove, isClosed, isOpsLike, type CaseUpdate } from '@/lib/brandCases';
import { caseDue } from '@/lib/taskTimeline';
import { holidaysAhead } from '@/lib/taskTimelineServer';
import { TASK_STATUS_CONFIG } from '@/lib/taskStatusConfig';
import { finishStamp } from '@/lib/taskFinish';
import { dayKey } from '@/lib/taskGrid';

/** null = every client (Ops, admins, Arun); otherwise the clients this person is the account lead of. */
export async function caseClients(user: { id: string; role: string; department?: string | null }): Promise<string[] | null> {
  if (isOpsLike(user, SEES_ALL_PEOPLE.has(user.id) || OPS_TEAM.has(user.id))) return null;
  return (await prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } })).map((c) => c.id);
}

export const opsPeople = async () => (await prisma.user.findMany({ where: { isActive: true, department: { in: ['Operations', 'operations', 'Ops', 'OPS'] } }, select: { id: true } })).map((u) => u.id);

const doc = (text: string) => ({ type: 'doc', content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) });

/** The task for the brand's KAM. Reported by whoever raised the case, so they (Ops) follow it too. */
export async function caseTask(c: { id: string; clientId: string; caseId: string; platform: string; subject: string; details: string | null; priority: string }, raisedById: string, raisedByName: string) {
  const client = await prisma.client.findUnique({ where: { id: c.clientId }, select: { name: true, accountLeadId: true, accountLead: { select: { isActive: true } } } });
  const assigneeId = client?.accountLeadId && client.accountLead?.isActive ? client.accountLeadId : raisedById;
  const now = new Date(), due = caseDue(`${c.subject} ${c.details ?? ''}`, now, await holidaysAhead(now));
  let task: { id: string; humanId: string; title: string } | undefined;
  for (let attempt = 1; attempt <= 5 && !task; attempt++) {
    try {
      task = await prisma.task.create({
        data: {
          humanId: await generateHumanId(null), title: `Case ${c.caseId} · ${c.platform}: ${c.subject}`.slice(0, 200),
          description: [`Marketplace case raised by ${raisedByName} for ${client?.name ?? 'the brand'}.`, c.details ?? '', `Follow it in Cases: /cases?case=${c.id}`].filter(Boolean).join('\n\n'),
          status: 'TO_DO', priority: c.priority === 'HIGH' ? 'P1' : 'P2', clientId: c.clientId, assigneeId, reporterId: raisedById,
          dueDate: due, estimatedMinutes: 30, itemType: 'TASK',
        },
        select: { id: true, humanId: true, title: true },
      });
    } catch (e) {
      const collision = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
      if (!collision || attempt === 5) throw e;
    }
  }
  if (!task) throw new Error('could not make the task');
  await createTaskHistory({ taskId: task.id, actorId: raisedById, action: 'TASK_CREATED', metadata: { title: task.title, itemType: 'TASK', caseId: c.id } }, prisma);
  if (assigneeId !== raisedById) await createNotification(assigneeId, 'TASK_ASSIGNED', `New case for ${client?.name ?? 'your brand'}`, task.title, `/tasks?task=${task.id}`);
  return task;
}

/** A case update also lands on its task as a comment, so the KAM sees it where they work. */
export async function noteOnTask(taskId: string | null, authorId: string, text: string) {
  if (!taskId) return;
  const t = await prisma.task.findUnique({ where: { id: taskId }, select: { id: true, deletedAt: true } });
  if (!t || t.deletedAt) return;
  await prisma.comment.create({ data: { taskId, authorId, body: doc(text), bodyText: text } });
}

/** A resolved or closed case finishes its task; a case opened again brings the task back. Shared tasks move by their parts. */
export async function syncCaseTask(taskId: string | null, caseFrom: string, caseTo: string, byId: string, at: Date = new Date()): Promise<boolean> {
  if (!taskId) return false;
  const t = await prisma.task.findUnique({ where: { id: taskId }, select: { status: true, deletedAt: true, assignMode: true } });
  if (!t || t.deletedAt || t.assignMode === 'TOGETHER' || t.assignMode === 'OFFER') return false;
  const to = caseTaskMove(isClosed(caseFrom), isClosed(caseTo), t.status);
  if (!to) return false;
  await prisma.task.update({ where: { id: taskId }, data: { status: to, ...finishStamp(t.status, to, byId, at) } });
  await createTaskHistory({
    taskId, actorId: byId, action: 'STATUS_CHANGED', fieldName: 'status', oldRawValue: t.status, newRawValue: to,
    oldValue: TASK_STATUS_CONFIG[t.status].label, newValue: TASK_STATUS_CONFIG[to].label, metadata: { source: 'CASE' },
  }, prisma);
  return true;
}

/**
 * An update on an open case sets its task's due date: the date the latest update gives ("within 6 business days"), else
 * the next working day. A date someone set by hand stays until it has passed.
 */
export async function pushCaseTaskDue(taskId: string | null, byId: string, updates: Pick<CaseUpdate, 'at' | 'text'>[]): Promise<boolean> {
  const last = [...updates].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (!taskId || !last) return false;
  const t = await prisma.task.findUnique({ where: { id: taskId }, select: { status: true, deletedAt: true, dueDate: true } });
  if (!t || t.deletedAt || t.status === 'DONE' || t.status === 'CLOSED') return false;
  const at = new Date(last.at), due = caseDue(last.text, at, await holidaysAhead(at));
  if (t.dueDate && dayKey(t.dueDate) === dayKey(due)) return false;
  if (t.dueDate && dayKey(t.dueDate) >= dayKey(new Date())) {
    const change = await prisma.taskHistory.findFirst({ where: { taskId, action: 'DUE_DATE_CHANGED' }, orderBy: { createdAt: 'desc' }, select: { metadata: true } });
    if (change && (change.metadata as { source?: string } | null)?.source !== 'CASE') return false;
  }
  await prisma.task.update({ where: { id: taskId }, data: { dueDate: due } });
  const day = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
  await createTaskHistory({ taskId, actorId: byId, action: 'DUE_DATE_CHANGED', fieldName: 'dueDate', oldValue: t.dueDate ? day(t.dueDate) : 'None', newValue: day(due), metadata: { source: 'CASE' } }, prisma);
  return true;
}
