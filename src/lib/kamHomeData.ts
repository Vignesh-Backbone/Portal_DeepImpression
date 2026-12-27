/** Puts "My Brands" together for one person: Command Centre figures, plan sheets, stock and the ads balances on record. */
import { prisma } from '@/lib/prisma';
import { canSee, type Scope } from '@/lib/commandCentreAccess';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { loadAmazonStock, loadCommandCentre, loadPlans, loadWalletSheets, DASHBOARDS } from '@/lib/commandCentreDrive';
import type { BrandView } from '@/lib/commandCentre';
import { approvedSheets } from '@/lib/planningServer';
import { istDayKey } from '@/lib/recurringSchedule';
import { inboundKey, type InboundMap } from '@/lib/kamHome';
import { QUIET_DAYS, withUpdates } from '@/lib/brandAlerts';
import { forecastMonth, nextMonth, runRate, type ForecastEvent } from '@/lib/forecast';
import { RETIRED_BRANDS, alertSignals, anomaliesOf, planFor, planSheetFor, planSignals, sortSignals, stockOf, stockSignals, walletSignals, walletsOf, mergeWallets, sheetWallets, type PlanSheet, type WalletRow, type WalletSheet } from '@/lib/kamHome';

async function typedWallets(): Promise<WalletRow[]> {
  const rows = await prisma.adWallet.findMany();
  return rows.map((r) => ({ brand: r.brand, platform: r.platform, balance: r.balance, lowAt: r.lowAt, noWallet: r.noWallet, updatedDay: istDayKey(r.updatedAt), updatedByName: r.updatedByName }));
}

/** The ads balances on record: the ones typed in the portal and the ones in the brands' "Ads Wallet Balance" sheets, newest winning. */
export async function walletRows(brands: BrandView[], fresh = false): Promise<WalletRow[]> {
  const [typed, sheets] = await Promise.all([typedWallets(), loadWalletSheets(fresh).catch((): WalletSheet[] => [])]);
  return mergeWallets(typed, sheetWallets(sheets, brands.map((b) => ({ slug: b.slug, platforms: b.platforms.map((p) => p.platform) })), (slug, name) => slugMatches(slug, [name])));
}

/** Amazon seller stock from the detail files fills in wherever the daily files gave no stock figure (not Amazon Vendor lines). */
function withStock(b: BrandView, stock: Map<string, number> | undefined): BrandView {
  if (!stock) return b;
  return { ...b, skus: b.skus.map((s) => (s.stock == null && /amazon/i.test(s.platform) && !/vendor/i.test(s.platform) && stock.has(s.sku) ? { ...s, stock: stock.get(s.sku)! } : s)) };
}

export async function loadKamHome(scope: Scope, fresh = false) {
  const today = istDayKey(), month = today.slice(0, 7);
  const only = (slug: string) => canSee(scope, slug) && !RETIRED_BRANDS.includes(slug);
  const [cc, plans, stock, clients] = await Promise.all([
    loadCommandCentre(today, fresh, { kind: 'mtd' }, only),
    // a plan the brand approved in Planning comes before the brand's plan sheet on Drive
    Promise.all([approvedSheets(month).catch((): PlanSheet[] => []), loadPlans(month, fresh).catch((): PlanSheet[] => [])]).then(([a, p]) => [...a, ...p]),
    loadAmazonStock(fresh).catch(() => new Map<string, Map<string, number>>()),
    prisma.client.findMany({ select: { id: true, name: true, brands: true, accountLead: { select: { id: true, name: true } } } }),
  ]);
  const fmonth = nextMonth(today), slugs = cc.brands.map((b) => b.slug);
  const [wallets, inbound, fsets, updates] = await Promise.all([
    walletRows(cc.brands, fresh),
    prisma.stockInbound.findMany({ where: { brand: { in: slugs }, status: 'OPEN' }, orderBy: { createdAt: 'desc' } }),
    prisma.brandForecast.findMany({ where: { brand: { in: slugs }, month: fmonth } }),
    prisma.brandAlertUpdate.findMany({ where: { brand: { in: slugs }, createdAt: { gte: new Date(Date.now() - 4 * QUIET_DAYS * 86_400_000) } } }),
  ]);
  const inboundOf = (slug: string): InboundMap => {
    const m: InboundMap = new Map();
    for (const r of inbound.filter((x) => x.brand === slug)) m.set(inboundKey(r.platform, r.sku), (m.get(inboundKey(r.platform, r.sku)) ?? 0) + r.qty);
    return m;
  };
  const clientOf = (slug: string) => clients.find((c) => slugMatches(slug, clientNames(c)));
  const kamOf = (slug: string) => clientOf(slug)?.accountLead?.name ?? null;
  const brands = cc.brands.map((raw) => {
    const b = withStock(raw, stock.get(raw.slug)), plan = planFor(b, planSheetFor(b.slug, plans), today), st = stockOf(b, inboundOf(b.slug)), w = walletsOf(b, wallets, today);
    const signals = withUpdates(sortSignals([...alertSignals(b.alerts), ...anomaliesOf(b), ...planSignals(b, plan), ...stockSignals(b, st), ...walletSignals(w)]), updates.filter((u) => u.brand === b.slug).map((u) => ({ ...u, at: u.createdAt })), new Date());
    return {
      slug: b.slug, name: b.name, currency: b.currency, kam: kamOf(b.slug), kamId: clientOf(b.slug)?.accountLead?.id ?? null, clientId: clientOf(b.slug)?.id ?? null, lastDate: b.lastDate,
      revenue: b.cur.revenue, units: b.cur.units, adSpend: b.cur.adSpend, adSales: b.cur.adSales, revenueChange: b.revenueChange, acos: b.acos, tacos: b.tacos,
      platforms: b.platforms.map((p) => ({ platform: p.platform, lastDate: p.lastDate, revenue: p.cur.revenue, revenueChange: p.revenueChange, adSpend: p.cur.adSpend, acos: p.acos })),
      spark: b.days.slice(-14).map((d) => d.revenue),
      plan, stock: { tracked: st.tracked, out: st.out, low: st.low, slow: st.slow, healthy: st.healthy, lines: st.lines }, wallets: w, signals,
      skus: b.skus.map((k) => ({ platform: k.platform, sku: k.sku, product: k.product, revenue: k.revenue, units: k.units, prevUnits: k.prevUnits, adSpend: k.adSpend, adSales: k.adSales, stock: k.stock })),
      inbound: inbound.filter((x) => x.brand === b.slug).map((x) => ({ id: x.id, platform: x.platform, sku: x.sku, product: x.product, qty: x.qty, kind: x.kind, ref: x.ref, expected: x.expected })),
      forecast: (() => {
        const set = fsets.find((f) => f.brand === b.slug), input = { growthPct: set?.growthPct ?? 0, events: ((set?.events ?? []) as unknown as ForecastEvent[]) };
        const rate = runRate(b.days, 30), f = forecastMonth(rate, fmonth, input);
        return { month: fmonth, rateDays: rate.days, rateUnits: rate.units, rateRevenue: rate.revenue, input, note: set?.note ?? null, units: f.units, revenue: f.revenue, baseUnits: f.baseUnits, baseRevenue: f.baseRevenue, eventUnits: f.eventUnits, eventRevenue: f.eventRevenue, byDay: f.byDay };
      })(),
      fullDashboard: Object.entries(DASHBOARDS).find(([, d]) => slugMatches(b.slug, [d.brand.replace(/[^a-z0-9]/g, '')]))?.[0] ?? null,
    };
  });
  return { today, month, allBrands: scope.all, lastRun: cc.lastRun, brands, unreadable: scope.all ? cc.unreadable : [] };
}
export type KamHome = Awaited<ReturnType<typeof loadKamHome>>;
