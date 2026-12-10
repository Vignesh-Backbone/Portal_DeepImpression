/**
 * On the 25th of every month (asked for by Vineeth, 10 Dec 2026): one task per brand for its KAM to upload next month's
 * SKU-wise plan and forecast (My Brands → the brand → Plan and stock alerts, and Forecast). Reporter is Arun, whom
 * the KAMs report to. Due on the last day of the month. Never makes the same task twice.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { generateHumanId } from '@/lib/taskIds';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { istDay, istMonth, monthLabel } from '@/lib/budgets/adBudgets';

export const planTaskTitle = (nextMonth: string, brand: string) => `Upload the ${monthLabel(nextMonth)} SKU-wise plan and forecast · ${brand}`.slice(0, 200);

/** Last day of the current month (India time), 6 pm. */
export function planDueDate(now: Date): Date {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 0, 18, 0) - 5.5 * 3600e3);
}

export async function createMonthlyPlanTasks(now = new Date(), force = false) {
  if (!force && istDay(now) !== 25) return { created: 0, reason: 'only on the 25th' };
  const next = istMonth(now, 1);
  const clients = await prisma.client.findMany({
    where: { status: 'ACTIVE', accountLeadId: { not: null }, NOT: { name: { contains: 'Backbone Internal' } } },
    select: { id: true, name: true, accountLeadId: true, accountLead: { select: { isActive: true } } },
    orderBy: { name: 'asc' },
  });
  const made: { kam: string; brand: string; taskId: string }[] = [];
  for (const c of clients) {
    if (!c.accountLeadId || !c.accountLead?.isActive) continue;
    const title = planTaskTitle(next, c.name);
    if (await prisma.task.count({ where: { clientId: c.id, title, deletedAt: { isSet: false } } })) continue;
    let task: { id: string } | undefined;
    for (let attempt = 1; attempt <= 5 && !task; attempt++) {
      try {
        task = await prisma.task.create({
          data: {
            humanId: await generateHumanId(null), title, itemType: 'TASK', status: 'TO_DO', priority: 'P2',
            description: `Upload ${c.name}'s SKU-wise sales plan and forecast for ${monthLabel(next)} before the month starts.\n\nWhere: My Brands → ${c.name} → "Plan and stock alerts" for the SKU plan, and "Forecast" for the forecast.\n\nThis task is made automatically on the 25th of every month.`,
            clientId: c.id, assigneeId: c.accountLeadId, reporterId: ESCALATION_LEAD_ID, dueDate: planDueDate(now), estimatedMinutes: 60,
          },
          select: { id: true },
        });
      } catch (e) {
        const collision = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
        if (!collision || attempt === 5) throw e;
      }
    }
    if (!task) continue;
    await createTaskHistory({ taskId: task.id, actorId: ESCALATION_LEAD_ID, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', monthlyPlan: next } }, prisma);
    made.push({ kam: c.accountLeadId, brand: c.name, taskId: task.id });
  }
  const byKam = new Map<string, string[]>();
  for (const m of made) byKam.set(m.kam, [...(byKam.get(m.kam) ?? []), m.brand]);
  for (const [kam, brands] of byKam) {
    await createNotification(kam, 'TASK_ASSIGNED', `Upload the ${monthLabel(next)} plan and forecast`, `New task${brands.length > 1 ? 's' : ''} for ${brands.join(', ')}: upload the SKU-wise plan and forecast by the end of the month.`, '/tasks', { email: true });
  }
  return { created: made.length, month: next, brands: made.map((m) => m.brand) };
}
