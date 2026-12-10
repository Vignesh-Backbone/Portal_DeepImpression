/** Runs the overdue escalation (rules in taskEscalation.ts) and sends one summary to Arun and one to Vineeth. */
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { ESCALATION_CEO_ID, ESCALATION_LEAD_ID, escalationStep } from '@/lib/taskEscalation';

const startOfTodayIST = (now: Date) => {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * 3600e3);
};

export async function runTaskEscalations(now = new Date(), dryRun = false) {
  const tasks = await prisma.task.findMany({
    where: {
      deletedAt: { isSet: false },
      OR: [
        { status: { notIn: ['DONE', 'CLOSED'] }, dueDate: { lt: startOfTodayIST(now) }, assigneeId: { not: null } },
        { escalatedToLeadAt: { not: null } },
        { escalatedToCeoAt: { not: null } },
      ],
    },
    select: { id: true, humanId: true, title: true, status: true, dueDate: true, assigneeId: true, escalatedToLeadAt: true, escalatedToCeoAt: true, escalationAckAt: true, assignee: { select: { name: true } } },
  });
  // Did Arun comment on or change a task after it was escalated to him?
  const waiting = tasks.filter((t) => t.escalatedToLeadAt && !t.escalatedToCeoAt && !t.escalationAckAt);
  const acted = new Set<string>();
  if (waiting.length) {
    const ids = waiting.map((t) => t.id), since = new Map(waiting.map((t) => [t.id, t.escalatedToLeadAt!.getTime()]));
    const [hist, comments] = await Promise.all([
      prisma.taskHistory.findMany({ where: { taskId: { in: ids }, actorId: ESCALATION_LEAD_ID }, select: { taskId: true, createdAt: true } }),
      prisma.comment.findMany({ where: { taskId: { in: ids }, authorId: ESCALATION_LEAD_ID }, select: { taskId: true, createdAt: true } }),
    ]);
    for (const r of [...hist, ...comments]) if (r.createdAt.getTime() > (since.get(r.taskId) ?? Infinity)) acted.add(r.taskId);
  }
  const toLead: typeof tasks = [], toCeo: typeof tasks = [], cleared: string[] = [];
  for (const t of tasks) {
    const step = escalationStep(t, now, acted.has(t.id));
    if (step === 'lead') toLead.push(t); else if (step === 'ceo') toCeo.push(t); else if (step === 'clear') cleared.push(t.id);
  }
  const line = (t: (typeof tasks)[number]) => `${t.humanId} ${t.title} (${t.assignee?.name ?? 'unassigned'}, due ${t.dueDate!.toISOString().slice(0, 10)})`;
  const summary = { toArun: toLead.length, toVineeth: toCeo.length, cleared: cleared.length, toArunList: toLead.map(line), toVineethList: toCeo.map(line) };
  if (dryRun) return { dryRun: true, ...summary };

  if (toLead.length) await prisma.task.updateMany({ where: { id: { in: toLead.map((t) => t.id) } }, data: { escalatedToLeadAt: now, escalationAckAt: null } });
  for (const t of toCeo) await prisma.task.update({ where: { id: t.id }, data: { escalatedToCeoAt: now, ...(t.escalatedToLeadAt ? {} : { escalatedToLeadAt: now }) } });
  if (cleared.length) await prisma.task.updateMany({ where: { id: { in: cleared } }, data: { escalatedToLeadAt: null, escalatedToCeoAt: null, escalationAckAt: null } });

  const list = (ts: typeof tasks) => ts.slice(0, 5).map(line).join('; ') + (ts.length > 5 ? `; and ${ts.length - 5} more` : '');
  if (toLead.length) await createNotification(ESCALATION_LEAD_ID, 'TASK_ASSIGNED', `${toLead.length} overdue task${toLead.length > 1 ? 's' : ''} escalated to you`,
    `${list(toLead)}. Press "I'm on it", comment or update each within 12 hours, or it goes to Vineeth.`, '/tasks/escalations', { email: true });
  if (toCeo.length) {
    const own = toCeo.filter((t) => t.assigneeId === ESCALATION_LEAD_ID).length;
    await createNotification(ESCALATION_CEO_ID, 'TASK_ASSIGNED', `${toCeo.length} overdue task${toCeo.length > 1 ? 's' : ''} escalated to you`,
      `${own ? `${own} of Arun's own, ` : ''}${toCeo.length - own ? `${toCeo.length - own} not answered by Arun within 12 hours: ` : ''}${list(toCeo)}.`, '/tasks/escalations', { email: true });
  }
  return summary;
}
