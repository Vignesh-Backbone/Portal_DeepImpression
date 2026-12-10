/** Monthly ad budgets: who may see and edit them, and the start-of-month reminder. */
import { prisma } from '@/lib/prisma';
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';
import { createNotification } from '@/lib/notifications';
import { BUDGET_OWNER_IDS, istDay, istMonth, monthLabel } from '@/lib/budgets/adBudgets';

/** Client ids this person may see and edit budgets for; null = every client (admins, Arun, the budget owner). */
export async function budgetClients(user: { id: string; role: string }): Promise<string[] | null> {
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id) || BUDGET_OWNER_IDS.includes(user.id)) return null;
  return (await prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } })).map((c) => c.id);
}

/**
 * Runs daily on the 1st to 5th (vercel.json). On the 1st it asks the budget owner (Anju) to upload this month's ad
 * budgets; on the 3rd and 5th it reminds again only for brands that had budgets last month and have none yet.
 */
export async function sendBudgetReminders(now = new Date()) {
  const day = istDay(now), month = istMonth(now), prev = istMonth(now, -1);
  if (![1, 3, 5].includes(day)) return { sent: 0, day, reason: 'not a reminder day' };
  const [thisMonth, lastMonth] = await Promise.all([
    prisma.adBudget.findMany({ where: { month }, select: { clientId: true } }),
    prisma.adBudget.findMany({ where: { month: prev }, select: { clientId: true } }),
  ]);
  const done = new Set(thisMonth.map((r) => r.clientId));
  const missingIds = [...new Set(lastMonth.map((r) => r.clientId))].filter((id) => !done.has(id));
  if (day !== 1 && !missingIds.length) return { sent: 0, day, reason: 'all brands set' };
  const names = missingIds.length ? (await prisma.client.findMany({ where: { id: { in: missingIds } }, select: { name: true }, orderBy: { name: 'asc' } })).map((c) => c.name) : [];
  const title = day === 1 ? `Upload the ad budgets for ${monthLabel(month)}` : `Ad budgets for ${monthLabel(month)} still missing`;
  const body = names.length
    ? `${day === 1 ? 'Brands with a budget last month' : 'Still missing'}: ${names.join(', ')}. Paste each brand's platform budgets on the Ad budgets page.`
    : `Enter each brand's platform budgets for ${monthLabel(month)} on the Ad budgets page.`;
  for (const id of BUDGET_OWNER_IDS) await createNotification(id, 'TASK_ASSIGNED', title, body, `/budgets?month=${month}`, { email: true });
  return { sent: BUDGET_OWNER_IDS.length, day, missing: names };
}
