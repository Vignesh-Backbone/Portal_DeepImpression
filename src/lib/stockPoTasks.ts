/**
 * Stock and PO check (Vineeth, 27 Dec 2026): every Monday, Wednesday and Thursday each KAM gets one priority task per
 * brand that has something to order: a PO to raise (Vendor Central and other PO-based SKUs) or stock to send to FBA.
 * A brand with nothing to order gets no task (28 Dec 2026: kept simple, missing figures alone make no task).
 * The working itself is on Planning → Stock and PO. Never makes the same task twice in a day.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { generateHumanId } from '@/lib/taskIds';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { RULES, isStockDay, stockSummary, stockToDo, type StockLine } from '@/lib/planning';
import { loadPlanning } from '@/lib/planningServer';

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const stockTaskTitle = (brand: string, day: string) => `Stock and PO check · ${brand} · ${dayLabel(day)}`.slice(0, 200);

/**
 * The task's text, kept short: what to order, the products (soonest to run out first, 20 at most), and the one thing to
 * do. Null when there is nothing to order or send: missing stock figures alone do not make a task.
 */
export function stockTaskText(brand: string, slug: string, lines: StockLine[]): string | null {
  const s = stockSummary(lines), act = stockToDo(lines), n = (x: number) => x.toLocaleString('en-IN');
  if (!act.length) return null;
  const urgent = act.filter((l) => l.urgent).length, left = [s.noStock ? `${s.noStock} with no stock figure` : '', s.unset ? `${s.unset} not marked FBA or PO` : ''].filter(Boolean).join(', ');
  return [
    s.po ? `Raise PO: ${s.po} product${s.po === 1 ? '' : 's'}, ${n(s.poQty)} units.` : '',
    s.fba ? `Send to FBA: ${s.fba} product${s.fba === 1 ? '' : 's'}, ${n(s.fbaQty)} units.` : '',
    urgent ? `${urgent} will run out in under ${RULES.FBA.lead} days: do these first.` : '',
    `\n${act.slice(0, 20).map((l) => `• ${l.product} (${l.sku}, ${l.platform}): ${l.action === 'RAISE_PO' ? 'raise PO for' : 'send'} ${n(l.qty)}. ${n(l.stock ?? 0)} in stock, lasts ${Math.round(l.cover ?? 0)} days${l.urgent ? ', urgent' : ''}`).join('\n')}${act.length > 20 ? `\n…and ${act.length - 20} more.` : ''}`,
    `\nWhat to do: open Planning → ${brand} → Stock and PO (/planning?brand=${slug}&tab=stock), check the quantities, press "Send to the brand", then close this task.`,
    left ? `Left out: ${left}.` : '',
  ].filter(Boolean).join('\n');
}

export async function createStockPoTasks(now = new Date(), force = false) {
  if (!force && !isStockDay(now)) return { created: 0, reason: 'only on Monday, Wednesday and Thursday' };
  const data = await loadPlanning({ all: true });
  const leads = await prisma.user.findMany({ where: { id: { in: [...new Set(data.brands.map((b) => b.kamId).filter((x): x is string => !!x))] }, isActive: true }, select: { id: true } });
  const active = new Set(leads.map((l) => l.id));
  const ist = new Date(now.getTime() + 330 * 60_000), due = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 18, 0) - 330 * 60_000);
  const made: { kam: string; brand: string }[] = [], skipped: string[] = [];
  for (const b of data.brands) {
    const text = stockTaskText(b.name, b.slug, b.stock);
    if (!text) continue;
    if (!b.clientId || !b.kamId || !active.has(b.kamId)) { skipped.push(b.name); continue; }
    const title = stockTaskTitle(b.name, data.today);
    if (await prisma.task.count({ where: { clientId: b.clientId, title, deletedAt: { isSet: false } } })) continue;
    let task: { id: string } | undefined;
    for (let attempt = 1; attempt <= 5 && !task; attempt++) {
      try {
        task = await prisma.task.create({
          data: { humanId: await generateHumanId(null), title, itemType: 'TASK', status: 'TO_DO', priority: 'P1', description: text, clientId: b.clientId, assigneeId: b.kamId, reporterId: ESCALATION_LEAD_ID, dueDate: due, estimatedMinutes: 30 },
          select: { id: true },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
      }
    }
    if (!task) continue;
    await createTaskHistory({ taskId: task.id, actorId: ESCALATION_LEAD_ID, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', stockPo: data.today } }, prisma);
    made.push({ kam: b.kamId, brand: b.name });
  }
  const byKam = new Map<string, string[]>();
  for (const m of made) byKam.set(m.kam, [...(byKam.get(m.kam) ?? []), m.brand]);
  for (const [kam, brands] of byKam) await createNotification(kam, 'TASK_ASSIGNED', 'Stock and PO check today', `The working is ready for ${brands.join(', ')}. Open Planning → Stock and PO.`, '/planning?tab=stock', { email: false });
  return { created: made.length, brands: made.map((m) => m.brand), noKam: skipped };
}
