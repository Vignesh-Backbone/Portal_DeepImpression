/**
 * The daily tasks from the product actions (asked for by Vineeth, 16 Dec 2026): for each brand with them switched on, one
 * open task per kind of work (stock, ads, cases, slow stock, listings) for its KAM, listing the products. The list is
 * refreshed every morning; the task is marked Done when nothing is left on it. Reporter is Arun, whom the KAMs report to.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { generateHumanId } from '@/lib/taskIds';
import { finishStamp } from '@/lib/taskFinish';
import { isFinished } from '@/lib/taskScore';
import { TASK_STATUS_CONFIG } from '@/lib/taskStatusConfig';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { brandName } from '@/lib/commandCentre';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { loadStockFiles, type StockFiles } from '@/lib/commandCentreDrive';
import { istDayKey } from '@/lib/recurringSchedule';
import { dueBy, type Timeline } from '@/lib/taskTimeline';
import { holidaysAhead } from '@/lib/taskTimelineServer';
import { noteOnTask } from '@/lib/brandCasesServer';
import { GROUP_LABEL, productLines, taskDescription, taskItems, taskStep, type ActionGroup, type ProductLine, type ProductState } from '@/lib/productActions';

const GROUPS = Object.keys(GROUP_LABEL) as ActionGroup[];
/** Stock and ads work is for the same day, the rest the next working day (Vineeth, 16 Dec 2026). */
const TIMELINE: Record<ActionGroup, Timeline> = { stock: 'SAME_DAY', ads: 'SAME_DAY', slow: 'SAME_DAY', case: 'ONE_DAY', listing: 'ONE_DAY' };

export async function brandLines(brand: string, files: StockFiles): Promise<ProductLine[]> {
  const rows = await prisma.brandProduct.findMany({ where: { brand }, select: { asin: true, state: true } });
  return productLines(files.now, new Map(rows.map((r) => [r.asin, r.state as ProductState])), files.earlier);
}

/** The client a brand belongs to, and its KAM when they are active. */
export async function brandClient(brand: string) {
  const clients = await prisma.client.findMany({ select: { id: true, name: true, brands: true, accountLeadId: true, accountLead: { select: { isActive: true } } } });
  const c = clients.find((x) => slugMatches(brand, clientNames(x)));
  return c ? { id: c.id, name: c.name, kamId: c.accountLeadId && c.accountLead?.isActive ? c.accountLeadId : null } : null;
}

export async function makeTask(data: Omit<Prisma.TaskUncheckedCreateInput, 'humanId'>) {
  for (let attempt = 1; ; attempt++) {
    try { return await prisma.task.create({ data: { ...data, humanId: await generateHumanId(null) }, select: { id: true, humanId: true } }); }
    catch (e) { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e; }
  }
}

/** Brings one brand's tasks in line with today's figures. */
export async function syncBrandTasks(brand: string, files: StockFiles, now = new Date()) {
  const client = await brandClient(brand);
  if (!client?.kamId) return { brand, skipped: 'no client or account lead for this brand' };
  const lines = await brandLines(brand, files), runDate = files.now.runDate, name = brandName(brand), made: string[] = [], done = { brand, created: 0, updated: 0, finished: 0 };
  for (const group of GROUPS) {
    const items = taskItems(lines, group), asins = [...new Set(items.map((i) => i.asin))], description = taskDescription(group, items, runDate);
    const rec = await prisma.productActionTask.findFirst({ where: { brand, group }, orderBy: { createdAt: 'desc' } });
    const task = rec && await prisma.task.findUnique({ where: { id: rec.taskId }, select: { id: true, status: true, description: true, deletedAt: true, doneAt: true, updatedAt: true } });
    const open = !!task && !task.deletedAt && !isFinished(task.status);
    const step = taskStep(items.length, rec ? { open, finishedAt: rec.finishedAt ?? task?.deletedAt ?? task?.doneAt ?? task?.updatedAt ?? null, byDesk: !!rec.finishedAt } : null, now);
    if (step === 'create') {
      const title = `${name}: ${GROUP_LABEL[group]}`;
      const t = await makeTask({ title, description, itemType: 'TASK', status: 'TO_DO', priority: group === 'stock' || group === 'ads' ? 'P1' : 'P2', clientId: client.id, assigneeId: client.kamId, reporterId: ESCALATION_LEAD_ID, dueDate: dueBy(TIMELINE[group], now, await holidaysAhead(now)), estimatedMinutes: 30 });
      await prisma.productActionTask.create({ data: { brand, group, taskId: t.id, description, asins, runDate } });
      await createTaskHistory({ taskId: t.id, actorId: ESCALATION_LEAD_ID, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', productActions: brand } }, prisma);
      made.push(`${GROUP_LABEL[group]} (${items.length})`); done.created++;
    } else if (step === 'update' && rec && task && rec.runDate !== runDate) {
      // a description someone rewrote is theirs; the new products still reach them as a comment
      if (task.description === rec.description && description !== rec.description) await prisma.task.update({ where: { id: task.id }, data: { description } });
      const added = items.filter((i) => !rec.asins.includes(i.asin));
      if (added.length) await noteOnTask(task.id, ESCALATION_LEAD_ID, `New on this list today (${runDate}):\n${added.map((i) => `• ${i.text}`).join('\n')}`);
      await prisma.productActionTask.update({ where: { id: rec.id }, data: { description: task.description === rec.description ? description : rec.description, asins, runDate } });
      done.updated++;
    } else if (step === 'finish' && rec && task) {
      await noteOnTask(task.id, ESCALATION_LEAD_ID, `Nothing is left on this list in the figures of ${runDate}, so Desk marked it Done.`);
      await prisma.task.update({ where: { id: task.id }, data: { status: 'DONE', ...finishStamp(task.status, 'DONE', client.kamId, now) } });
      await createTaskHistory({ taskId: task.id, actorId: ESCALATION_LEAD_ID, action: 'STATUS_CHANGED', fieldName: 'status', oldRawValue: task.status, newRawValue: 'DONE', oldValue: TASK_STATUS_CONFIG[task.status].label, newValue: TASK_STATUS_CONFIG.DONE.label, metadata: { source: 'PRODUCT_ACTIONS' } }, prisma);
      await prisma.productActionTask.update({ where: { id: rec.id }, data: { finishedAt: now, asins: [], runDate } });
      done.finished++;
    }
  }
  if (made.length) await createNotification(client.kamId, 'TASK_ASSIGNED', `${name}: product actions for today`, `New task${made.length > 1 ? 's' : ''}: ${made.join(', ')}.`, '/tasks');
  return done;
}

/** Every morning, after the 9 am figures. Brands whose figures are not from today are left alone. */
export async function syncProductActionTasks(now = new Date()) {
  const on = await prisma.brandActionSetting.findMany({ where: { autoTasks: true }, select: { brand: true } });
  if (!on.length) return { brands: [] };
  const files = await loadStockFiles(true), today = istDayKey(now), brands: unknown[] = [];
  for (const { brand } of on) {
    const f = files.get(brand);
    if (!f || f.now.runDate !== today || !f.now.rows.length) { brands.push({ brand, skipped: f ? `figures are from ${f.now.runDate}` : 'no stock file' }); continue; }
    try { brands.push(await syncBrandTasks(brand, f, now)); } catch (e) { console.error('product-actions:', brand, (e as Error).message); brands.push({ brand, skipped: 'failed' }); }
  }
  return { brands };
}
