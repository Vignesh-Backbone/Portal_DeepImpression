/** Runs the Monday inventory health: one task per brand for its KAM (see weeklyStockHealth.ts). */
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { istDayKey } from '@/lib/recurringSchedule';
import { dueBy } from '@/lib/taskTimeline';
import { holidaysAhead } from '@/lib/taskTimelineServer';
import { loadKamHome } from '@/lib/kamHomeData';
import { brandClient, makeTask } from '@/lib/productActionTasks';
import { mondayOf, weeklyHealth } from '@/lib/weeklyStockHealth';

export async function runWeeklyStockHealth(now = new Date(), only?: string) {
  const home = await loadKamHome({ all: true }, true), weekOf = mondayOf(istDayKey(now)), holidays = await holidaysAhead(now), out: unknown[] = [];
  for (const b of home.brands) {
    if (only && b.slug !== only) continue;
    try {
      const client = await brandClient(b.slug);
      if (!client?.kamId) { out.push({ brand: b.slug, skipped: 'no client or active account lead' }); continue; }
      const h = weeklyHealth(b.name, b.stock, weekOf);
      const already = await prisma.task.findFirst({ where: { title: h.title, clientId: client.id, deletedAt: { isSet: false } }, select: { id: true } });
      if (already) { out.push({ brand: b.slug, skipped: 'already made this week' }); continue; }
      const t = await makeTask({ title: h.title, description: h.description, itemType: 'TASK', status: 'TO_DO', priority: h.urgent ? 'P1' : 'P2', team: 'KEY_ACCOUNTS', clientId: client.id, assigneeId: client.kamId, reporterId: ESCALATION_LEAD_ID, dueDate: dueBy(h.urgent ? 'SAME_DAY' : 'ONE_DAY', now, holidays), estimatedMinutes: 45 });
      await createTaskHistory({ taskId: t.id, actorId: ESCALATION_LEAD_ID, action: 'TASK_CREATED', metadata: { title: h.title, itemType: 'TASK', weeklyStockHealth: b.slug } }, prisma);
      await createNotification(client.kamId, 'TASK_ASSIGNED', `${b.name}: inventory health for this week`, `${h.counts.out} out of stock, ${h.counts.low} under 20 days, ${h.counts.slow} slow.`, '/tasks');
      out.push({ brand: b.slug, task: t.humanId, ...h.counts });
    } catch (e) { console.error('stock-health:', b.slug, (e as Error).message); out.push({ brand: b.slug, skipped: 'failed' }); }
  }
  return { weekOf, brands: out };
}
