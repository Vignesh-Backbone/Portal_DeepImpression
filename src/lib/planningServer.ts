/** Planning, read side: every brand a person may see, with its SKUs over two months, stock working and monthly plan. */
import { prisma } from '@/lib/prisma';
import { canSee, type Scope } from '@/lib/commandCentreAccess';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { loadAmazonStock, loadCommandCentre, loadLines } from '@/lib/commandCentreDrive';
import { istDayKey } from '@/lib/recurringSchedule';
import { RETIRED_BRANDS, type PlanSheet } from '@/lib/kamHome';
import { nextMonth, type ForecastEvent } from '@/lib/forecast';
import { draftPlan, eventLift, guessModel, monthBefore, skuBases, skuKey, stockLine, targetSheet, type Model, type TargetLine } from '@/lib/planning';

export const targetId = (brand: string, month: string) => `${brand}|${month}`;
export const setupId = (brand: string, platform: string, sku: string) => `${brand}|${skuKey(platform, sku)}`;
export const isMonth = (m: unknown): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** The month being planned: next month from the 15th on, this month before that. */
export const planningMonth = (today: string) => (+today.slice(8) >= 15 ? nextMonth(today) : today.slice(0, 7));

const DECISION: Record<string, string> = { APPROVED: 'APPROVED', CHANGES: 'CHANGES', REJECTED: 'REJECTED' };

/** Plans that were sent take the brand's answer from their approval request the first time anyone looks. */
export async function syncedTargets(where: { month?: string; brand?: { in: string[] } }) {
  const rows = await prisma.monthlyTarget.findMany({ where });
  const open = rows.filter((r) => r.status === 'SENT' && r.requestId);
  if (!open.length) return rows;
  const reqs = await prisma.approvalRequest.findMany({ where: { id: { in: open.map((r) => r.requestId!) } }, select: { id: true, decision: true, decidedAt: true, revokedAt: true } });
  for (const r of open) {
    const q = reqs.find((x) => x.id === r.requestId), status = q?.decision ? DECISION[q.decision] : q?.revokedAt || !q ? 'DRAFT' : null;
    if (!status) continue;
    r.status = status; r.decidedAt = q?.decidedAt ?? null;
    await prisma.monthlyTarget.update({ where: { id: r.id }, data: { status, decidedAt: r.decidedAt } });
  }
  return rows;
}

/** The month's plans that brands have approved. They come before the plan sheets on Drive. */
export async function approvedSheets(month: string): Promise<PlanSheet[]> {
  return (await syncedTargets({ month })).filter((t) => t.status === 'APPROVED').map(targetSheet);
}

export async function loadPlanning(scope: Scope, askedMonth?: string | null, fresh = false) {
  const today = istDayKey(), month = isMonth(askedMonth) ? askedMonth : planningMonth(today);
  const months: [string, string] = [monthBefore(month, 2), monthBefore(month, 1)];
  const only = (slug: string) => canSee(scope, slug) && !RETIRED_BRANDS.includes(slug);
  const days = Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${months[0]}-01T00:00:00Z`)) / 864e5) + 1;
  const lines = await loadLines(today, Math.max(days, 35), only, fresh);
  const cc = await loadCommandCentre(today, false, undefined, only);
  // as in My Brands: Amazon seller stock comes from the detail files wherever the daily files carry no stock figure
  const amazonStock = await loadAmazonStock(fresh).catch(() => new Map<string, Map<string, number>>());
  const slugs = [...lines.keys()];
  const [clients, setups, inbound, targets, forecasts, budgets] = await Promise.all([
    prisma.client.findMany({ select: { id: true, name: true, brands: true, accountLead: { select: { id: true, name: true } } } }),
    prisma.skuSetup.findMany({ where: { brand: { in: slugs } } }),
    prisma.stockInbound.findMany({ where: { brand: { in: slugs }, status: 'OPEN' } }),
    syncedTargets({ month, brand: { in: slugs } }),
    prisma.brandForecast.findMany({ where: { brand: { in: slugs }, month } }),
    prisma.adBudget.findMany({ where: { month } }),
  ]);
  const brands = slugs.sort().map((slug) => {
    const meta = cc.brands.find((b) => b.slug === slug), client = clients.find((c) => slugMatches(slug, clientNames(c)));
    const az = amazonStock.get(slug), currency = meta?.currency ?? 'INR';
    const bases = skuBases(lines.get(slug)!, months).map((b) => (b.stock == null && az?.has(b.sku) && /amazon/i.test(b.platform) && !/vendor/i.test(b.platform) ? { ...b, stock: az.get(b.sku)!, stockDate: null } : b));
    const setup = new Map(setups.filter((s) => s.brand === slug).map((s) => [skuKey(s.platform, s.sku), { model: s.model as Model, casePack: s.casePack }]));
    const inb = new Map<string, number>();
    for (const r of inbound.filter((x) => x.brand === slug)) inb.set(skuKey(r.platform, r.sku), (inb.get(skuKey(r.platform, r.sku)) ?? 0) + r.qty);
    const fc = forecasts.find((f) => f.brand === slug), events = (fc?.events ?? []) as unknown as ForecastEvent[];
    const budget = client ? budgets.filter((b) => b.clientId === client.id && b.currency === currency).reduce((t, b) => t + b.amount, 0) : 0;
    const saved = targets.find((t) => t.brand === slug), growthPct = saved?.growthPct ?? fc?.growthPct ?? 0, lift = eventLift(month, events);
    return {
      slug, name: meta?.name ?? slug, currency, clientId: client?.id ?? null, clientName: client?.name ?? null, kam: client?.accountLead?.name ?? null, kamId: client?.accountLead?.id ?? null,
      lastDate: meta?.lastDate ?? null, bases,
      setup: bases.map((b) => { const s = setup.get(skuKey(b.platform, b.sku)); return { platform: b.platform, sku: b.sku, model: s?.model ?? guessModel(b.platform), casePack: s?.casePack ?? 1, confirmed: !!s }; }),
      stock: bases.map((b) => { const s = setup.get(skuKey(b.platform, b.sku)); return stockLine(b, s?.model ?? guessModel(b.platform), s?.casePack ?? 1, inb.get(skuKey(b.platform, b.sku)) ?? 0); }),
      plan: {
        growthPct, lift, events: events.map((e) => e.name), adBudget: budget || null,
        draft: draftPlan(bases, month, { growthPct, lift, adBudget: budget || null }),
        saved: saved ? { status: saved.status, lines: saved.lines as unknown as TargetLine[], units: saved.units, revenue: saved.revenue, adSpend: saved.adSpend, sentAt: saved.sentAt, decidedAt: saved.decidedAt, requestId: saved.requestId } : null,
      },
    };
  }).filter((b) => b.bases.length);
  return { today, month, months, allBrands: scope.all, brands, unreadable: scope.all ? cc.unreadable : [] };
}
export type Planning = Awaited<ReturnType<typeof loadPlanning>>;
export type PlanningBrand = Planning['brands'][number];
