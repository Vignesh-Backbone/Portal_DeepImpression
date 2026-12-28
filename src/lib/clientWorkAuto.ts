/**
 * Finished tasks reach the brand by themselves (Vineeth, 28 Dec 2026: nobody was logging them by hand).
 * Each finished, non-private task of a client whose title can go out as it is (fitForBrand) gets one "work for the brand" entry, already approved; the account lead
 * can still reword or remove it on the brand page, and a removed one never comes back. A task that is reopened,
 * made private or deleted loses its automatic entry. Runs when the record is read, so every way of finishing a task
 * is covered and older tasks fill in without a separate job.
 */
import { prisma } from '@/lib/prisma';
import { teamOf, type Team } from '@/lib/clientWork';
import { jobFor } from '@/lib/winCapture';
import { istDayKey } from '@/lib/recurringSchedule';

export const AUTO_DAYS = 60;
const FINISHED = ['DONE', 'VERIFIED', 'CLOSED'];

export interface DoneTask {
  id: string; humanId: string; title: string; itemType: string; actualMinutes: number | null;
  doneAt: Date | null; closedAt: Date | null; updatedAt: Date;
  assignee: { id: string; name: string | null; department: string | null } | null;
}
export interface AutoEntry {
  id: string; taskId: string; date: string; title: string; team: Team; job: string; minutes: number | null;
  doneById: string; doneByName: string; sourceNote: string;
}

/**
 * Whether a task title can go to the brand as it is. Left out: tasks Desk made from a mail thread or a marketplace case
 * (cases have their own place on the brand's page), Desk's own alerts ("Brand · Platform: run rate down 38%"),
 * and anything about Backbone's billing or its own tools. Those stay on the brand page's list to be logged by hand.
 */
export function fitForBrand(title: string): boolean {
  const t = title.trim();
  if (/^(re|reply|fwd?|fw)\s*:/i.test(t) || /^case\s+[\d-]{6,}/i.test(t)) return false;
  if (/^[^:]{2,70} · [^:]{2,50}: /.test(t)) return false;
  return !/\b(invoice|payment|overdue|outstanding|retainer|renewal|salary|gst|tds|internal|kwick|n8n|desk|password|login)\b/i.test(t);
}

/** The entries to add: one per finished task that has none yet (removed ones count as having one). No database here. */
export function autoEntries(tasks: DoneTask[], haveTaskIds: Set<string>): AutoEntry[] {
  return tasks.filter((t) => !haveTaskIds.has(t.id) && t.itemType !== 'BUG' && t.assignee && t.title.trim().length >= 3 && fitForBrand(t.title)).map((t) => {
    const team = teamOf(t.assignee!.department), title = t.title.trim().replace(/\s+/g, ' ').slice(0, 200);
    return {
      id: `task_${t.id}`, taskId: t.id, date: istDayKey(t.doneAt ?? t.closedAt ?? t.updatedAt), title, team, job: jobFor(team, title),
      minutes: t.actualMinutes && t.actualMinutes > 0 ? t.actualMinutes : null, doneById: t.assignee!.id, doneByName: t.assignee!.name ?? 'Backbone',
      sourceNote: `Added by Desk when ${t.humanId} was finished. Reword it or remove it if the brand should not see it.`,
    };
  });
}

export async function syncTaskWork(clientId: string, now = new Date()): Promise<number> {
  try {
    const since = new Date(+now - AUTO_DAYS * 86_400_000);
    const [tasks, auto] = await Promise.all([
      prisma.task.findMany({
        where: { clientId, deletedAt: { isSet: false }, isPrivate: false, status: { in: FINISHED as never[] }, updatedAt: { gte: since } },
        select: { id: true, humanId: true, title: true, itemType: true, actualMinutes: true, doneAt: true, closedAt: true, updatedAt: true, assignee: { select: { id: true, name: true, department: true } } },
        orderBy: { updatedAt: 'desc' }, take: 1000,
      }),
      prisma.clientWork.findMany({ where: { clientId, source: 'TASK' }, select: { id: true, taskId: true, status: true, reviewedById: true }, take: 5000 }),
    ]);
    const ids = tasks.map((t) => t.id);
    const have = ids.length ? await prisma.clientWork.findMany({ where: { taskId: { in: ids } }, select: { taskId: true } }) : [];
    const add = autoEntries(tasks, new Set(have.map((h) => h.taskId!).filter(Boolean)));
    let made = 0;
    for (const e of add) {
      // the id is built from the task, so two readers at once cannot make two entries
      await prisma.clientWork.create({ data: {
        ...e, clientId, count: 1, kind: 'KEPT_RUNNING', currency: 'INR', createdById: e.doneById, source: 'TASK', sourceRef: e.taskId,
        status: 'APPROVED', reviewedByName: 'Desk (automatic)', reviewedAt: now,
      } }).then(() => { made += 1; }).catch(() => {});
    }
    // an automatic entry nobody touched goes when its task is no longer finished, or was made private or deleted
    const stale = auto.filter((a) => a.status === 'APPROVED' && !a.reviewedById && a.taskId);
    if (stale.length) {
      const still = await prisma.task.findMany({ where: { id: { in: stale.map((a) => a.taskId!) }, deletedAt: { isSet: false }, isPrivate: false, status: { in: FINISHED as never[] } }, select: { id: true } });
      const ok = new Set(still.map((t) => t.id)), gone = stale.filter((a) => !ok.has(a.taskId!)).map((a) => a.id);
      if (gone.length) await prisma.clientWork.deleteMany({ where: { id: { in: gone } } });
    }
    return made;
  } catch { return 0; } // the page still opens with what is already recorded
}
