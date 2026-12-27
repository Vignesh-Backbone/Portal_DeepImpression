/**
 * Stock and PO check (Vineeth, 27 Dec 2026): every Monday, Wednesday and Thursday each KAM gets one priority task per
 * brand that needs something: a PO to raise (Vendor Central and other PO-based SKUs), stock to send to FBA, SKUs whose
 * type is not set, or stock figures that are missing. A brand with enough stock everywhere gets no task.
 * The working itself is on Planning → Stock and PO. Never makes the same task twice in a day.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { generateHumanId } from '@/lib/taskIds';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { ACTION_LABEL, isStockDay, stockSummary, type StockLine } from '@/lib/planning';
import { loadPlanning } from '@/lib/planningServer';

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const stockTaskTitle = (brand: string, day: string) => `Stock and PO check · ${brand} · ${dayLabel(day)}`.slice(0, 200);

/** The task's text: the totals first, then the SKUs that need action, most urgent first (20 at most). */
export function stockTaskText(brand: string, slug: string, lines: StockLine[]): string | null {
  const s = stockSummary(lines);
  if (!s.po && !s.fba && !s.unset && !s.noStock) return null;
  const act = lines.filter((l) => l.qty > 0).sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.cover ?? 0) - (b.cover ?? 0));
  return [
    `Stock and PO working for ${brand}.`,
    s.po ? `Raise PO: ${s.po} SKU${s.po === 1 ? '' : 's'}, ${s.poQty.toLocaleString('en-IN')} units.` : '',
    s.fba ? `Send to FBA: ${s.fba} SKU${s.fba === 1 ? '' : 's'}, ${s.fbaQty.toLocaleString('en-IN')} units.` : '',
    s.urgent ? `${s.urgent} will run out before new stock can arrive.` : '',
    s.unset ? `${s.unset} SKU${s.unset === 1 ? ' has' : 's have'} no type yet: mark FBA or PO based in SKU setup.` : '',
    s.noStock ? `${s.noStock} SKU${s.noStock === 1 ? ' has' : 's have'} no stock figure, so nothing can be worked out for them.` : '',
    act.length ? `\n${act.slice(0, 20).map((l) => `• ${l.platform} · ${l.product} (${l.sku}): ${ACTION_LABEL[l.action]} ${l.qty.toLocaleString('en-IN')} units; ${l.stock} in stock, ${Math.round(l.cover ?? 0)} days of cover${l.urgent ? ' (urgent)' : ''}`).join('\n')}${act.length > 20 ? `\n…and ${act.length - 20} more.` : ''}` : '',
    `\nFull working, Excel and the approval link for the brand: Planning → ${brand} → Stock and PO (/planning?brand=${slug}&tab=stock).`,
    'Get the brand\'s approval where a PO or a shipment needs it, then close this task.',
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
