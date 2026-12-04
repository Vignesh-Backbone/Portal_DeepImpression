import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { formatEffort } from '@/lib/effortUtils';
import { generateHumanId } from '@/lib/taskIds';
import { SKIP_OPEN_TEXT, istDayKey, occursOn, runId, shortDay, skipOpenReason, type Schedule } from '@/lib/recurringSchedule';

export interface RunOutcome {
  templateId: string;
  title:      string;
  result:     'created' | 'skipped';
  reason?:    string;
  taskId?:    string;
}

const NOT_OPEN = ['DONE', 'CLOSED', 'VERIFIED'] as const;
const noon = (key: string) => new Date(`${key}T12:00:00Z`);

/**
 * Makes today's task for every recurring template that is due today.
 *
 * Each template gets one RecurringRun row per day with the id "<template>:<day>". The row is claimed BEFORE the
 * task is made, and an id can only exist once, so if the daily job and a page load run at the same moment only one
 * of them creates the task. Days that were missed (the app was down) are not made up afterwards.
 */
export async function runRecurringTasks(now: Date = new Date(), only?: string): Promise<RunOutcome[]> {
  const day = istDayKey(now);
  const templates = await prisma.recurringTask.findMany({ where: { active: true, startDate: { lte: day }, ...(only ? { id: only } : {}) } });
  if (!templates.length) return [];

  const holidays = await getHolidayKeySet(noon(day), noon(day));
  const isHoliday = (k: string) => holidays.has(k);
  const out: RunOutcome[] = [];

  for (const t of templates) {
    const schedule: Schedule = { frequency: t.frequency, weekdays: t.weekdays, dayOfMonth: t.dayOfMonth, startDate: t.startDate, endDate: t.endDate };
    if (!occursOn(schedule, day, isHoliday)) continue;

    // Claim the day. If someone else already did, there is nothing to do.
    const id = runId(t.id, day);
    try {
      await prisma.recurringRun.create({ data: { id, recurringId: t.id, day } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
      throw e;
    }

    const skip = async (reason: string) => {
      await prisma.recurringRun.update({ where: { id }, data: { skipped: reason } });
      out.push({ templateId: t.id, title: t.title, result: 'skipped', reason });
    };

    let task: { id: string; title: string; humanId: string } | undefined;
    try {
      if (t.skipIfOpen) {
        const open = await prisma.task.findFirst({ where: { recurringId: t.id, deletedAt: { isSet: false }, status: { notIn: [...NOT_OPEN] } }, select: { humanId: true } });
        if (open) { await skip(skipOpenReason(open.humanId)); continue; }
      }

      let assigneeId: string | undefined;
      if (t.assigneeId) {
        const a = await prisma.user.findUnique({ where: { id: t.assigneeId }, select: { isActive: true } });
        if (!a?.isActive) { await skip('the assignee is no longer active'); continue; }
        assigneeId = t.assigneeId;
      }
      const client = await prisma.client.findUnique({ where: { id: t.clientId }, select: { id: true } });
      if (!client) { await skip('the client no longer exists'); continue; }

      for (let attempt = 1; attempt <= 5 && !task; attempt++) {
        const humanId = await generateHumanId(t.projectId);
        try {
          task = await prisma.task.create({
            data: {
              humanId, title: `${t.title} — ${shortDay(day)}`, description: t.description ?? undefined,
              status: 'TO_DO', priority: t.priority, clientId: t.clientId, projectId: t.projectId ?? undefined,
              assigneeId, reporterId: t.createdById, team: t.team ?? undefined,
              dueDate: noon(day), estimatedMinutes: t.estimatedMinutes, itemType: 'TASK',
              recurringId: t.id, recurringDay: day,
            },
            select: { id: true, title: true, humanId: true },
          });
        } catch (e) {
          const collision = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && (e.meta?.target as string[] | undefined)?.includes('humanId');
          if (!collision || attempt === 5) throw e;
        }
      }
      if (!task) throw new Error('could not make the task');

      await prisma.recurringRun.update({ where: { id }, data: { taskId: task.id } });
      await createTaskHistory({ taskId: task.id, actorId: t.createdById, action: 'TASK_CREATED', metadata: { title: task.title, itemType: 'TASK', priority: t.priority, estimatedMinutes: t.estimatedMinutes, assigneeId: assigneeId ?? null, recurring: true } }, prisma);
      await createTaskHistory({ taskId: task.id, actorId: t.createdById, action: 'ESTIMATED_EFFORT_SET', fieldName: 'estimatedMinutes', newValue: formatEffort(t.estimatedMinutes), newRawValue: String(t.estimatedMinutes) }, prisma);
      if (assigneeId && assigneeId !== t.createdById) {
        await createNotification(assigneeId, 'TASK_ASSIGNED', `Today's task: "${task.title}"`, 'A recurring task, made for today.', `/tasks?task=${task.id}`);
      }
      out.push({ templateId: t.id, title: t.title, result: 'created', taskId: task.id });
    } catch (e) {
      // If no task was made yet, let a later run try this day again. If the task exists, keep the claim so the day
      // can never get a second one; only its history entry or notification is missing.
      if (!task) await prisma.recurringRun.delete({ where: { id } }).catch(() => {});
      console.error('recurring task failed', t.id, e);
    }
  }
  return out;
}

let lastLazyRun = 0;
/** Called when someone opens the Task Board, so the day's tasks exist even if the daily job has not run yet. */
export async function ensureRecurringTasks(now: Date = new Date()): Promise<void> {
  if (now.getTime() - lastLazyRun < 5 * 60 * 1000) return;
  lastLazyRun = now.getTime();
  await runRecurringTasks(now).catch((e) => console.error('recurring tasks (on open) failed', e));
}

/**
 * For open tasks made by a recurring template: how many later days were skipped because this one was still open.
 * The board shows it as "Not done for N days" on the one card instead of making a new card every day.
 */
export async function skippedDaysFor<T extends { id: string; status: string; recurringId?: string | null; recurringDay?: string | null }>(tasks: T[]): Promise<Map<string, number>> {
  const open = tasks.filter((t) => t.recurringId && t.recurringDay && !(NOT_OPEN as readonly string[]).includes(t.status));
  const out = new Map<string, number>();
  if (!open.length) return out;
  const runs = await prisma.recurringRun.findMany({
    where: { recurringId: { in: [...new Set(open.map((t) => t.recurringId as string))] }, skipped: { contains: SKIP_OPEN_TEXT } },
    select: { recurringId: true, day: true },
  });
  for (const t of open) out.set(t.id, runs.filter((r) => r.recurringId === t.recurringId && r.day > (t.recurringDay as string)).length);
  return out;
}
