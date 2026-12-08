/** Puts "My Brands" together for one person: Command Centre figures, plan sheets, stock and the ads balances on record. */
import { prisma } from '@/lib/prisma';
import { canSee, type Scope } from '@/lib/commandCentreAccess';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { loadAmazonStock, loadCommandCentre, loadPlans, DASHBOARDS } from '@/lib/commandCentreDrive';
import type { BrandView } from '@/lib/commandCentre';
import { istDayKey } from '@/lib/recurringSchedule';
import { RETIRED_BRANDS, alertSignals, anomaliesOf, planFor, planSheetFor, planSignals, sortSignals, stockOf, stockSignals, walletSignals, walletsOf, type PlanSheet, type WalletRow } from '@/lib/kamHome';

export async function walletRows(): Promise<WalletRow[]> {
  const rows = await prisma.adWallet.findMany();
  return rows.map((r) => ({ brand: r.brand, platform: r.platform, balance: r.balance, lowAt: r.lowAt, noWallet: r.noWallet, updatedDay: istDayKey(r.updatedAt), updatedByName: r.updatedByName }));
}

/** Amazon seller stock from the detail files fills in wherever the daily files gave no stock figure (not Amazon Vendor lines). */
function withStock(b: BrandView, stock: Map<string, number> | undefined): BrandView {
  if (!stock) return b;
  return { ...b, skus: b.skus.map((s) => (s.stock == null && /amazon/i.test(s.platform) && !/vendor/i.test(s.platform) && stock.has(s.sku) ? { ...s, stock: stock.get(s.sku)! } : s)) };
}

export async function loadKamHome(scope: Scope, fresh = false) {
  const today = istDayKey(), month = today.slice(0, 7);
  const only = (slug: string) => canSee(scope, slug) && !RETIRED_BRANDS.includes(slug);
  const [cc, plans, stock, wallets, clients] = await Promise.all([
    loadCommandCentre(today, fresh, { kind: 'mtd' }, only),
    loadPlans(month, fresh).catch((): PlanSheet[] => []),
    loadAmazonStock(fresh).catch(() => new Map<string, Map<string, number>>()),
    walletRows(),
    prisma.client.findMany({ select: { name: true, brands: true, accountLead: { select: { name: true } } } }),
  ]);
  const kamOf = (slug: string) => clients.find((c) => slugMatches(slug, clientNames(c)))?.accountLead?.name ?? null;
  const brands = cc.brands.map((raw) => {
    const b = withStock(raw, stock.get(raw.slug)), plan = planFor(b, planSheetFor(b.slug, plans), today), st = stockOf(b), w = walletsOf(b, wallets, today);
    const signals = sortSignals([...alertSignals(b.alerts), ...anomaliesOf(b), ...planSignals(b, plan), ...stockSignals(b, st), ...walletSignals(w)]);
    return {
      slug: b.slug, name: b.name, currency: b.currency, kam: kamOf(b.slug), lastDate: b.lastDate,
      revenue: b.cur.revenue, units: b.cur.units, adSpend: b.cur.adSpend, adSales: b.cur.adSales, revenueChange: b.revenueChange, acos: b.acos, tacos: b.tacos,
      platforms: b.platforms.map((p) => ({ platform: p.platform, lastDate: p.lastDate, revenue: p.cur.revenue, revenueChange: p.revenueChange, adSpend: p.cur.adSpend, acos: p.acos })),
      spark: b.days.slice(-14).map((d) => d.revenue),
      plan, stock: { tracked: st.tracked, out: st.out, low: st.low, slow: st.slow, lines: st.lines.filter((l) => l.state !== 'ok').slice(0, 8) }, wallets: w, signals,
      fullDashboard: Object.entries(DASHBOARDS).find(([, d]) => slugMatches(b.slug, [d.brand.replace(/[^a-z0-9]/g, '')]))?.[0] ?? null,
    };
  });
  return { today, month, allBrands: scope.all, lastRun: cc.lastRun, brands, unreadable: scope.all ? cc.unreadable : [] };
}
export type KamHome = Awaited<ReturnType<typeof loadKamHome>>;
