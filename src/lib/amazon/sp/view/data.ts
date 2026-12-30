import { syncTaskWork } from '@/lib/clientWorkAuto';
import { prisma } from '@/lib/prisma';
import { addDays, todayIn } from '../../rows';
import { marketplaceFor } from '../config';
import { timezoneFor } from '../pull/specs';
import { bucketOf, profitOf, type ProfitSummary } from './profit';
import { lastDayOf, monthsBack, pnlOf, type Ordered, type Pnl } from './pnl';
import { caseKey, reimburseOf, stockOf, type RaisedCase, type ReimburseSummary, type StockSummary } from './stock';
import { adsSummary, feedOf, type AdsSummary, type FeedDay } from './ads';
import { loadRows, previousRange } from '@/lib/amazon/read';
import { weekStart } from '@/lib/amazon/rows';
import { istDay } from '@/lib/clientDaily';
import { CURRENCY, change, eachDay, isCustomerOrder, orderState, plainReason, rangeOf, share, stateName, sumOf, topBy, type Range, type Sums } from './shape';

// Reads what the daily pulls stored and shapes it for the client's Amazon page and its downloads. Read-only.

export interface AmazonAccount {
  id: string; kind: 'seller' | 'vendor' | 'ads'; country: string; label: string; currency: string; syncedAt: Date | null; historyFrom: string | null;
  /** The client's Amazon Ads accounts for this store that Desk reads. Empty when none is linked. */
  adIds: string[];
}

/**
 * The Amazon accounts of one client that this login may see (a login limited to "UAE" sees only that store): its
 * connected seller and vendor accounts, each with the ads accounts of the same store, and then any ads account of a
 * store that has no seller or vendor account connected, as an ads-only entry.
 */
export async function accountsOf(clientId: string, regions: string[] = []): Promise<AmazonAccount[]> {
  // hiddenAt is read and checked here, not in the query: an account that was never hidden has no such field, and a null filter does not match a missing field.
  const [rows, allAds] = await Promise.all([
    prisma.amazonSellerConnection.findMany({ where: { clientId }, orderBy: { createdAt: 'asc' }, select: { id: true, country: true, accountType: true, dataSyncedAt: true, dataBackfilledAt: true } }),
    prisma.amazonAdAccount.findMany({ where: { clientId, isEnabled: true }, orderBy: { createdAt: 'asc' }, select: { hiddenAt: true, id: true, name: true, countryCode: true, currency: true, accountType: true, lastSyncedAt: true, syncedFrom: true } }),
  ]);
  const ads = allAds.filter((x) => !x.hiddenAt);
  const placeOf = (c: string) => marketplaceFor(c)?.label ?? c;
  const out: (AmazonAccount & { place: string })[] = rows.map((r) => {
    const place = placeOf(r.country), kind = r.accountType === 'vendor' ? 'vendor' as const : 'seller' as const;
    const here = ads.filter((x) => x.countryCode === r.country), same = here.filter((x) => x.accountType === kind);
    return { id: r.id, kind, country: r.country, place, label: `Amazon ${place} · ${kind === 'vendor' ? 'Vendor' : 'Seller'}`, currency: CURRENCY[r.country] ?? 'USD', syncedAt: r.dataSyncedAt, historyFrom: r.dataBackfilledAt ? addDays(r.dataBackfilledAt.toISOString().slice(0, 10), -30) : null, adIds: (same.length ? same : here).map((x) => x.id) };
  });
  const covered = new Set(rows.map((r) => r.country));
  const alone = ads.filter((x) => !covered.has(x.countryCode));
  for (const x of alone) {
    const place = placeOf(x.countryCode), several = alone.filter((y) => y.countryCode === x.countryCode).length > 1;
    out.push({ id: x.id, kind: 'ads', country: x.countryCode, place, label: `Amazon ${place} · Ads${several ? ` · ${x.name}` : ''}`, currency: x.currency || CURRENCY[x.countryCode] || 'USD', syncedAt: x.lastSyncedAt, historyFrom: x.syncedFrom, adIds: [x.id] });
  }
  return out.filter((a) => !regions.length || regions.includes(a.place)).map(({ place: _place, ...a }) => a);
}

export const todayFor = (a: Pick<AmazonAccount, 'country'>, now = new Date()) => todayIn(timezoneFor(a.country), now);

export interface DayPoint extends Sums { date: string }
export interface ProductLine { asin: string; name: string | null; sku: string | null; units: number; revenue: number; sessions: number; pageViews: number; conversion: number | null; buyBox: number | null; price: number | null; stock: number | null; inbound: number | null }
export interface OrderRow { date: string; orderId: string; sku: string; asin: string | null; name: string | null; qty: number; amount: number; status: string; state: ReturnType<typeof orderState>; channel: string; place: string }
export interface ReturnLine { date: string; orderId: string | null; sku: string | null; asin: string | null; name: string | null; qty: number; reason: string; channel: string; disposition: string | null }

export interface SellerView {
  kind: 'seller'; range: Range; now: Sums; before: Sums; delta: Record<keyof Sums, number | null>; conversion: number | null; days: DayPoint[]; daysWithData: number;
  products: ProductLine[];
  orders: { count: number; cancelled: number; pending: number; units: number; value: number; fba: number; business: number; states: { name: string; qty: number; value: number }[]; hours: number[]; rows: OrderRow[] };
  returns: { units: number; rate: number | null; reasons: { name: string; qty: number }[]; rows: ReturnLine[] };
  stockDay: string | null;
}

const catalogue = async (connectionId: string) => {
  const items = await prisma.amazonSpProduct.findMany({ where: { connectionId }, select: { sku: true, asin: true, name: true, price: true } });
  const byAsin = new Map<string, { name: string | null; sku: string; price: number | null }>(), bySku = new Map<string, { name: string | null; asin: string | null }>();
  for (const p of items) {
    bySku.set(p.sku, { name: p.name, asin: p.asin });
    if (p.asin && !byAsin.has(p.asin)) byAsin.set(p.asin, { name: p.name, sku: p.sku, price: p.price });
  }
  return { byAsin, bySku };
};

async function latestStock(connectionId: string, kind: 'F' | 'V') {
  const last = await prisma.amazonSpStock.findFirst({ where: { connectionId, kind }, orderBy: { date: 'desc' }, select: { date: true } });
  if (!last) return { day: null as string | null, rows: [] as { sku: string; asin: string | null; fulfillable: number; unsellable: number; inbound: number; total: number; value: number | null }[] };
  const rows = await prisma.amazonSpStock.findMany({ where: { connectionId, kind, date: last.date }, select: { sku: true, asin: true, fulfillable: true, unsellable: true, inbound: true, total: true, value: true } });
  return { day: last.date, rows };
}

/** Everything the seller page shows. `full` loads every order and return line for a download instead of the newest few. */
export async function sellerView(a: AmazonAccount, rangeKey: string | null | undefined, now = new Date(), full = false): Promise<SellerView> {
  const range = rangeOf(rangeKey, todayFor(a, now)), id = a.id, inRange = { gte: range.from, lte: range.to };
  const [totals, byAsin, cat, stock, allLines, returned] = await Promise.all([
    prisma.amazonSpDaily.findMany({ where: { connectionId: id, kind: 'ST', asin: '*', date: { gte: range.prevFrom, lte: range.to } }, select: { date: true, units: true, revenue: true, orderItems: true, sessions: true, pageViews: true } }),
    prisma.amazonSpDaily.groupBy({ by: ['asin'], where: { connectionId: id, kind: 'ST', asin: { not: '*' }, date: inRange }, _sum: { units: true, revenue: true, sessions: true, pageViews: true }, _avg: { buyBox: true } }),
    catalogue(id), latestStock(id, 'F'),
    prisma.amazonSpOrderLine.findMany({ where: { connectionId: id, date: inRange }, orderBy: { purchasedAt: 'desc' }, take: 50_000, select: { date: true, hour: true, orderId: true, sku: true, asin: true, qty: true, price: true, status: true, channel: true, salesChannel: true, state: true, city: true, b2b: true } }),
    prisma.amazonSpReturn.findMany({ where: { connectionId: id, date: inRange }, orderBy: { date: 'desc' }, take: 20_000 }),
  ]);

  const cur = totals.filter((t) => t.date >= range.from), sums = sumOf(cur), before = sumOf(totals.filter((t) => t.date < range.from));
  const byDay = new Map(cur.map((t) => [t.date, t]));
  const days = eachDay(range.from, range.to).map((date) => ({ date, ...sumOf(byDay.has(date) ? [byDay.get(date)!] : []) }));

  const stockByAsin = new Map<string, { stock: number; inbound: number }>();
  for (const s of stock.rows) { const k = s.asin ?? s.sku, e = stockByAsin.get(k) ?? { stock: 0, inbound: 0 }; e.stock += s.fulfillable; e.inbound += s.inbound; stockByAsin.set(k, e); }
  const products: ProductLine[] = byAsin.map((p) => {
    const c = cat.byAsin.get(p.asin), s = stockByAsin.get(p.asin), units = p._sum.units ?? 0, sessions = p._sum.sessions ?? 0;
    return { asin: p.asin, name: c?.name ?? null, sku: c?.sku ?? null, units, revenue: Math.round((p._sum.revenue ?? 0) * 100) / 100, sessions, pageViews: p._sum.pageViews ?? 0, conversion: share(units, sessions), buyBox: p._avg.buyBox ?? null, price: c?.price ?? null, stock: s?.stock ?? null, inbound: s?.inbound ?? null };
  }).sort((x, y) => y.revenue - x.revenue || y.sessions - x.sessions);

  const lines = allLines.filter((l) => isCustomerOrder(l.salesChannel));
  const live = lines.filter((l) => orderState(l.status) !== 'Cancelled');
  const ids = (list: typeof lines) => new Set(list.map((l) => l.orderId)).size;
  const hours = Array.from({ length: 24 }, () => 0);
  for (const l of live) hours[l.hour] += l.qty;
  const nameOf = (sku: string | null, asin: string | null) => (sku && cat.bySku.get(sku)?.name) || (asin && cat.byAsin.get(asin)?.name) || null;
  const orders: SellerView['orders'] = {
    count: ids(live), cancelled: ids(lines) - ids(live), pending: ids(lines.filter((l) => orderState(l.status) === 'Pending')),
    units: live.reduce((s, l) => s + l.qty, 0), value: Math.round(live.reduce((s, l) => s + l.price, 0) * 100) / 100,
    fba: ids(live.filter((l) => /amazon/i.test(l.channel ?? ''))), business: ids(live.filter((l) => l.b2b)),
    states: topBy(live, (l) => stateName(l.state, a.country), (l) => ({ qty: l.qty, value: l.price }), 10), hours,
    rows: (full ? lines : lines.slice(0, 100)).map((l) => ({ date: l.date, orderId: l.orderId, sku: l.sku, asin: l.asin, name: nameOf(l.sku, l.asin), qty: l.qty, amount: l.price, status: l.status ?? '', state: orderState(l.status), channel: /amazon/i.test(l.channel ?? '') ? 'Amazon (FBA)' : 'Self-shipped', place: [l.city, stateName(l.state, a.country)].filter(Boolean).join(', ') })),
  };

  const returnUnits = returned.reduce((s, r) => s + r.qty, 0);
  const returns: SellerView['returns'] = {
    units: returnUnits, rate: share(returnUnits, orders.units),
    reasons: topBy(returned, (r) => plainReason(r.reason), (r) => ({ qty: r.qty }), 8).map(({ name, qty }) => ({ name, qty })),
    rows: (full ? returned : returned.slice(0, 100)).map((r) => ({ date: r.date, orderId: r.orderId, sku: r.sku, asin: r.asin, name: nameOf(r.sku, r.asin), qty: r.qty, reason: plainReason(r.reason), channel: r.channel === 'FBA' ? 'Amazon (FBA)' : 'Self-shipped', disposition: r.disposition })),
  };

  const delta = { units: change(sums.units, before.units), revenue: change(sums.revenue, before.revenue), orderItems: change(sums.orderItems, before.orderItems), sessions: change(sums.sessions, before.sessions), pageViews: change(sums.pageViews, before.pageViews) };
  return { kind: 'seller', range, now: sums, before, delta, conversion: share(sums.units, sums.sessions), days, daysWithData: cur.length, products, orders, returns, stockDay: stock.day };
}

export interface VendorDay { date: string; units: number; revenue: number; shippedUnits: number; returnedUnits: number; views: number }
export interface VendorProduct { asin: string; units: number; revenue: number; shippedUnits: number; returnedUnits: number; views: number; conversion: number | null; stock: number | null; openPo: number | null }
export interface VendorView {
  kind: 'vendor'; range: Range; now: Omit<VendorDay, 'date'>; delta: Record<'units' | 'revenue' | 'shippedUnits' | 'views', number | null>; days: VendorDay[]; lastDay: string | null;
  products: VendorProduct[]; stockDay: string | null; stockUnits: number; openPoUnits: number;
}

/** A vendor account: what Amazon ordered from customers' side (ordered units and revenue), what it shipped, and page views. */
export async function vendorView(a: AmazonAccount, rangeKey: string | null | undefined, now = new Date()): Promise<VendorView> {
  const range = rangeOf(rangeKey, todayFor(a, now)), id = a.id, span = { gte: range.prevFrom, lte: range.to }, inRange = { gte: range.from, lte: range.to };
  const [salesByDay, viewsByDay, salesByAsin, viewsByAsin, stock] = await Promise.all([
    prisma.amazonSpDaily.groupBy({ by: ['date'], where: { connectionId: id, kind: 'VS', date: span }, _sum: { units: true, revenue: true, shippedUnits: true, returnedUnits: true } }),
    prisma.amazonSpDaily.groupBy({ by: ['date'], where: { connectionId: id, kind: 'VT', date: span }, _sum: { pageViews: true } }),
    prisma.amazonSpDaily.groupBy({ by: ['asin'], where: { connectionId: id, kind: 'VS', date: inRange }, _sum: { units: true, revenue: true, shippedUnits: true, returnedUnits: true } }),
    prisma.amazonSpDaily.groupBy({ by: ['asin'], where: { connectionId: id, kind: 'VT', date: inRange }, _sum: { pageViews: true } }),
    latestStock(id, 'V'),
  ]);
  const views = new Map(viewsByDay.map((v) => [v.date, v._sum.pageViews ?? 0])), sales = new Map(salesByDay.map((s) => [s.date, s._sum]));
  const point = (date: string): VendorDay => { const s = sales.get(date); return { date, units: s?.units ?? 0, revenue: Math.round((s?.revenue ?? 0) * 100) / 100, shippedUnits: s?.shippedUnits ?? 0, returnedUnits: s?.returnedUnits ?? 0, views: views.get(date) ?? 0 }; };
  const add = (list: VendorDay[]) => list.reduce((t, d) => ({ units: t.units + d.units, revenue: Math.round((t.revenue + d.revenue) * 100) / 100, shippedUnits: t.shippedUnits + d.shippedUnits, returnedUnits: t.returnedUnits + d.returnedUnits, views: t.views + d.views }), { units: 0, revenue: 0, shippedUnits: 0, returnedUnits: 0, views: 0 });
  const days = eachDay(range.from, range.to).map(point), cur = add(days), prev = add(eachDay(range.prevFrom, range.prevTo).map(point));
  const dated = [...sales.keys(), ...views.keys()].filter((d) => d >= range.from).sort();

  const stockByAsin = new Map(stock.rows.map((s) => [s.asin ?? s.sku, s])), viewsOf = new Map(viewsByAsin.map((v) => [v.asin, v._sum.pageViews ?? 0]));
  const asins = new Set([...salesByAsin.map((s) => s.asin), ...viewsOf.keys()]), soldOf = new Map(salesByAsin.map((s) => [s.asin, s._sum]));
  const products: VendorProduct[] = [...asins].map((asin) => {
    const s = soldOf.get(asin), v = viewsOf.get(asin) ?? 0, st = stockByAsin.get(asin), units = s?.units ?? 0;
    return { asin, units, revenue: Math.round((s?.revenue ?? 0) * 100) / 100, shippedUnits: s?.shippedUnits ?? 0, returnedUnits: s?.returnedUnits ?? 0, views: v, conversion: share(units, v), stock: st ? st.fulfillable : null, openPo: st ? st.inbound : null };
  }).sort((x, y) => y.revenue - x.revenue || y.views - x.views);

  return {
    kind: 'vendor', range, now: cur, days, lastDay: dated.length ? dated[dated.length - 1] : null, products,
    delta: { units: change(cur.units, prev.units), revenue: change(cur.revenue, prev.revenue), shippedUnits: change(cur.shippedUnits, prev.shippedUnits), views: change(cur.views, prev.views) },
    stockDay: stock.day, stockUnits: stock.rows.reduce((s, r) => s + r.fulfillable, 0), openPoUnits: stock.rows.reduce((s, r) => s + r.inbound, 0),
  };
}

export interface ProfitView extends ProfitSummary { range: Range; names: Record<string, { name: string | null; asin: string | null }>; payouts: { count: number; newest: string | null }; firstDay: string | null }

/** Profit for the days in the range, by the day Amazon posted each amount to a payout statement. */
export async function profitView(a: AmazonAccount, rangeKey: string | null | undefined, now = new Date()): Promise<ProfitView> {
  const range = rangeOf(rangeKey, todayFor(a, now)), id = a.id;
  const [lines, costs, cat, heads, first] = await Promise.all([
    prisma.amazonSpSettlementLine.groupBy({ by: ['sku', 'txType', 'amountType', 'description'], where: { connectionId: id, date: { gte: range.from, lte: range.to } }, _sum: { amount: true, qty: true } }),
    prisma.amazonSpCost.findMany({ where: { connectionId: id }, orderBy: { updatedAt: 'asc' }, select: { sku: true, cost: true } }),
    catalogue(id),
    prisma.amazonSpSettlement.findMany({ where: { connectionId: id }, select: { endDate: true, depositDate: true } }),
    prisma.amazonSpSettlementLine.findFirst({ where: { connectionId: id }, orderBy: { date: 'asc' }, select: { date: true } }),
  ]);
  const sum = profitOf(lines.map((l) => ({ sku: l.sku, txType: l.txType, amountType: l.amountType, description: l.description, amount: l._sum.amount ?? 0, qty: l._sum.qty ?? 0 })), new Map(costs.map((c) => [c.sku, c.cost])));
  const names: ProfitView['names'] = {};
  for (const p of sum.products) names[p.sku] = cat.bySku.get(p.sku) ?? { name: null, asin: null };
  const ends = heads.map((h) => h.endDate ?? h.depositDate).filter((d): d is string => !!d).sort();
  return { ...sum, range, names, payouts: { count: heads.length, newest: ends.length ? ends[ends.length - 1] : null }, firstDay: first?.date ?? null };
}

export interface PnlView extends Pnl { notes: Record<string, string>; monthKeys: string[]; names: Record<string, { name: string | null; asin: string | null }>; payouts: { count: number; newest: string | null }; firstDay: string | null; orderedFrom: string | null }
export const PNL_MONTHS = 6;

/** The monthly P&L of a seller account: the last six calendar months, from payout statements, the ads account and the costs entered. */
export async function pnlView(a: AmazonAccount, now = new Date()): Promise<PnlView> {
  const today = todayFor(a, now), months = monthsBack(today, PNL_MONTHS), id = a.id, from = `${months[0]}-01`;
  // only the store's own seller ads: a vendor ads account of the same brand and country is another business's spend
  const adIds = a.adIds.length ? (await prisma.amazonAdAccount.findMany({ where: { id: { in: a.adIds } }, select: { id: true, accountType: true } })).filter((x) => x.accountType === 'seller').map((x) => x.id) : [];
  const [byMonth, costs, cat, heads, first, sold, ads, spent] = await Promise.all([
    Promise.all(months.map((m) => prisma.amazonSpSettlementLine.groupBy({ by: ['sku', 'txType', 'amountType', 'description'], where: { connectionId: id, date: { gte: `${m}-01`, lte: lastDayOf(m) } }, _sum: { amount: true, qty: true } }))),
    prisma.amazonSpCost.findMany({ where: { connectionId: id }, orderBy: { updatedAt: 'asc' }, select: { sku: true, cost: true } }),
    catalogue(id),
    prisma.amazonSpSettlement.findMany({ where: { connectionId: id }, select: { endDate: true, depositDate: true } }),
    prisma.amazonSpSettlementLine.findFirst({ where: { connectionId: id }, orderBy: { date: 'asc' }, select: { date: true } }),
    prisma.amazonSpDaily.findMany({ where: { connectionId: id, kind: 'ST', asin: '*', date: { gte: from, lt: today } }, select: { date: true, units: true, revenue: true } }),
    adIds.length ? loadRows(adIds, 'CAMPAIGN', { from, to: today }) : null,
    prisma.amazonSpExpense.findMany({ where: { connectionId: id, month: { in: months } }, orderBy: { updatedAt: 'asc' }, select: { month: true, amount: true, note: true } }),
  ]);
  const lines = new Map(months.map((m, i) => [m, byMonth[i].map((l) => ({ sku: l.sku, txType: l.txType, amountType: l.amountType, description: l.description, amount: l._sum.amount ?? 0, qty: l._sum.qty ?? 0 }))]));
  const ordered = new Map<string, Ordered>();
  for (const d of sold) { const m = d.date.slice(0, 7), o = ordered.get(m) ?? { sales: 0, units: 0, days: 0 }; o.sales = Math.round((o.sales + d.revenue) * 100) / 100; o.units += d.units; o.days++; ordered.set(m, o); }
  // ads rows older than about 60 days are weekly totals dated their Monday: a week across a month end counts in the month it starts in
  const spend = ads ? new Map<string, number>() : null;
  for (const r of ads ?? []) { const m = String(r.date).slice(0, 7); if (months.includes(m)) spend!.set(m, (spend!.get(m) ?? 0) + (r.cost ?? 0)); }
  const notes: Record<string, string> = {};
  for (const e of spent) if (e.note) notes[e.month] = e.note;
  const p = pnlOf(months, lines, new Map(costs.map((c) => [c.sku, c.cost])), spend, ordered, new Map(spent.map((e) => [e.month, e.amount])));
  const names: PnlView['names'] = {};
  for (const x of p.products) names[x.sku] = cat.bySku.get(x.sku) ?? { name: null, asin: null };
  const ends = heads.map((h) => h.endDate ?? h.depositDate).filter((d): d is string => !!d).sort();
  return { ...p, notes, monthKeys: months, names, payouts: { count: heads.length, newest: ends.length ? ends[ends.length - 1] : null }, firstDay: first?.date ?? null, orderedFrom: sold.length ? sold.map((d) => d.date).sort()[0] : null };
}

/** Saves the other expenses of some months of one account; null or 0 clears a month. Returns how many changed. */
export async function saveExpenses(connectionId: string, rows: { month: string; amount: number | null; note?: string | null }[], by: string): Promise<number> {
  let n = 0;
  for (const r of rows) {
    const have = await prisma.amazonSpExpense.findMany({ where: { connectionId, month: r.month }, select: { amount: true, note: true } });
    const note = r.note?.trim().slice(0, 200) || null;
    if (!r.amount) { if (have.length) { await prisma.amazonSpExpense.deleteMany({ where: { connectionId, month: r.month } }); n++; } continue; }
    if (have.length === 1 && have[0].amount === r.amount && (have[0].note ?? null) === note) continue;
    if (have.length) await prisma.amazonSpExpense.deleteMany({ where: { connectionId, month: r.month } });
    await prisma.amazonSpExpense.create({ data: { connectionId, month: r.month, amount: r.amount, note, updatedBy: by.slice(0, 80) } });
    n++;
  }
  return n;
}

export interface BrandPnl { accountId: string; clientId: string; client: string; label: string; currency: string; adsLinked: boolean; hasPayouts: boolean; newestPayout: string | null; unitsNoCost: number; months: { month: string; sales: number; afterAds: number; profit: number | null }[]; total: { sales: number; afterAds: number; profit: number | null } }

/** Every connected seller account's P&L, newest three months and the six-month total, for the team's own page. */
export async function allBrandsPnl(now = new Date()): Promise<BrandPnl[]> {
  const conns = await prisma.amazonSellerConnection.findMany({ select: { clientId: true, accountType: true } });
  const ids = [...new Set(conns.filter((c) => c.accountType !== 'vendor').map((c) => c.clientId).filter((x): x is string => !!x))];
  const clients = await prisma.client.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const out: BrandPnl[] = [];
  for (const c of clients.sort((x, y) => x.name.localeCompare(y.name))) {
    for (const a of (await accountsOf(c.id)).filter((x) => x.kind === 'seller')) {
      const v = await pnlView(a, now), pick = (m: Pnl['total']) => ({ sales: m.pay.buckets.sales, afterAds: m.afterAds, profit: m.profit });
      out.push({ accountId: a.id, clientId: c.id, client: c.name, label: a.label, currency: a.currency, adsLinked: v.adsLinked, hasPayouts: v.hasPayouts, newestPayout: v.payouts.newest, unitsNoCost: v.total.pay.unitsSold - v.total.pay.unitsWithCost, months: v.months.slice(-3).map((m) => ({ month: m.month, ...pick(m) })), total: pick(v.total) });
    }
  }
  return out;
}

/** Saves the cost of one unit for some SKUs of one account; null clears it. Returns how many changed. */
export async function saveCosts(connectionId: string, costs: { sku: string; cost: number | null }[], by: string): Promise<number> {
  let n = 0;
  for (const c of costs) {
    const have = await prisma.amazonSpCost.findMany({ where: { connectionId, sku: c.sku }, select: { id: true, cost: true } });
    if (c.cost == null) { if (have.length) { await prisma.amazonSpCost.deleteMany({ where: { connectionId, sku: c.sku } }); n++; } continue; }
    if (have.length === 1 && have[0].cost === c.cost) continue;
    if (have.length) await prisma.amazonSpCost.deleteMany({ where: { connectionId, sku: c.sku } });
    await prisma.amazonSpCost.create({ data: { connectionId, sku: c.sku, cost: c.cost, updatedBy: by.slice(0, 80) } });
    n++;
  }
  return n;
}

export interface AdsView extends AdsSummary {
  /** false: no ads account of this store is linked in Desk, so there are no ads numbers to show. */
  linked: boolean; range: Range; syncedAt: Date | null; historyFrom: string | null; feed: FeedDay[];
}

/**
 * The store's ads for the days in the range, and what the Backbone team did in those days (up to today). Read only:
 * the ads themselves are changed by the team from the staff side of Desk, never from here.
 */
export async function adsView(a: AmazonAccount, clientId: string, rangeKey: string | null | undefined, now = new Date()): Promise<AdsView> {
  const today = todayFor(a, now), range = rangeOf(rangeKey, today), r = { from: range.from, to: range.to }, ids = a.adIds;
  const since = new Date(`${range.from}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 1);
  await syncTaskWork(clientId);
  const [rows, prev, terms, meta, work, changes] = await Promise.all([
    ids.length ? loadRows(ids, 'CAMPAIGN', r) : [],
    ids.length ? loadRows(ids, 'CAMPAIGN', previousRange(r)) : [],
    ids.length ? prisma.amazonAdsDaily.groupBy({
      by: ['searchTerm'], where: { accountId: { in: ids }, level: 'SEARCH_TERM', sales: { gt: 0 }, OR: [{ period: 'D', date: { gte: r.from, lte: r.to } }, { period: 'W', date: { gte: weekStart(r.from), lte: r.to } }] },
      _sum: { impressions: true, clicks: true, cost: true, sales: true, orders: true, units: true }, orderBy: { _sum: { sales: 'desc' } }, take: 100,
    }) : [],
    ids.length ? prisma.amazonAdAccount.findMany({ where: { id: { in: ids } }, select: { lastSyncedAt: true, syncedFrom: true } }) : [],
    prisma.clientWork.findMany({ where: { clientId, status: 'APPROVED', date: { gte: range.from, lte: today } }, orderBy: { date: 'desc' }, take: 500, select: { date: true, title: true, team: true, doneByName: true } }),
    ids.length ? prisma.amazonChangeLog.findMany({ where: { accountId: { in: ids }, status: { in: ['APPLIED', 'PARTIAL'] }, appliedAt: { gte: since } }, orderBy: { appliedAt: 'desc' }, take: 300, select: { type: true, items: true, appliedAt: true, appliedById: true } }) : [],
  ]);
  const people = changes.length ? await prisma.user.findMany({ where: { id: { in: [...new Set(changes.map((c) => c.appliedById).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const sum = adsSummary(rows, prev, terms.filter((t) => t.searchTerm).map((t) => ({ term: t.searchTerm!, impressions: t._sum.impressions ?? 0, clicks: t._sum.clicks ?? 0, cost: t._sum.cost ?? 0, sales: t._sum.sales ?? 0, orders: t._sum.orders ?? 0, units: t._sum.units ?? 0 })), r);
  const synced = meta.map((m) => m.lastSyncedAt).filter((d): d is Date => !!d).sort((x, y) => y.getTime() - x.getTime())[0] ?? null;
  const from = meta.map((m) => m.syncedFrom).filter((d): d is string => !!d).sort()[0] ?? null;
  return {
    ...sum, linked: ids.length > 0, range, syncedAt: synced, historyFrom: from,
    feed: feedOf(work, changes.filter((c) => c.appliedAt).map((c) => ({ day: istDay(c.appliedAt!), type: c.type, items: c.items, who: (c.appliedById && nameOf.get(c.appliedById)) || null })), range.from, today),
  };
}

export interface StockView extends StockSummary { range: Range; stockDay: string | null; days: { date: string; units: number }[]; salesDays: number }

/** Stock at Amazon on the newest count, against the units sold in the range. */
export async function stockView(a: AmazonAccount, rangeKey: string | null | undefined, now = new Date()): Promise<StockView> {
  const range = rangeOf(rangeKey, todayFor(a, now)), id = a.id, inRange = { gte: range.from, lte: range.to };
  const last = await prisma.amazonSpStock.findFirst({ where: { connectionId: id, kind: 'F' }, orderBy: { date: 'desc' }, select: { date: true } });
  const [rows, listings, sold, dated, costs, trend] = await Promise.all([
    last ? prisma.amazonSpStock.findMany({ where: { connectionId: id, kind: 'F', date: last.date }, select: { sku: true, asin: true, fulfillable: true, unsellable: true, reserved: true, inbound: true } }) : [],
    prisma.amazonSpProduct.findMany({ where: { connectionId: id }, select: { sku: true, asin: true, name: true, mfnQty: true, channel: true } }),
    prisma.amazonSpDaily.groupBy({ by: ['asin'], where: { connectionId: id, kind: 'ST', asin: { not: '*' }, date: inRange }, _sum: { units: true } }),
    prisma.amazonSpDaily.findMany({ where: { connectionId: id, kind: 'ST', asin: '*', date: inRange }, select: { date: true } }),
    prisma.amazonSpCost.findMany({ where: { connectionId: id }, orderBy: { updatedAt: 'asc' }, select: { sku: true, cost: true } }),
    prisma.amazonSpStock.groupBy({ by: ['date'], where: { connectionId: id, kind: 'F', date: { gte: range.from } }, _sum: { fulfillable: true } }),
  ]);
  const salesDays = new Set(dated.map((d) => d.date)).size || range.days;
  const sum = stockOf(rows, listings.map((l) => ({ sku: l.sku, asin: l.asin, name: l.name, mfnQty: l.mfnQty, fba: /amazon/i.test(l.channel ?? '') })), new Map(sold.map((x) => [x.asin, x._sum.units ?? 0])), salesDays, new Map(costs.map((c) => [c.sku, c.cost])));
  return { ...sum, range, stockDay: last?.date ?? null, salesDays, days: trend.map((t) => ({ date: t.date, units: t._sum.fulfillable ?? 0 })).sort((x, y) => x.date.localeCompare(y.date)) };
}

export interface ReimburseView extends ReimburseSummary { range: Range; names: Record<string, string | null>; months: string[]; ledgerMonths: string[]; listed: boolean }

/** What Amazon paid back in the range, and the units its warehouses lost or damaged in the calendar months the range touches. */
export async function reimburseView(a: AmazonAccount, clientId: string, rangeKey: string | null | undefined, now = new Date()): Promise<ReimburseView> {
  const range = rangeOf(rangeKey, todayFor(a, now)), id = a.id;
  const months = [...new Set(eachDay(range.from, range.to).map((d) => d.slice(0, 7)))];
  const [pay, since, ledger, cat, any, teamCases] = await Promise.all([
    prisma.amazonSpSettlementLine.groupBy({ by: ['sku', 'txType', 'amountType', 'description'], where: { connectionId: id, date: { gte: range.from, lte: range.to } }, _sum: { amount: true } }),
    prisma.amazonSpReimbursement.findMany({ where: { connectionId: id, date: { gte: `${months[0]}-01` } }, orderBy: { date: 'desc' }, take: 20_000 }),
    prisma.amazonSpLedger.findMany({ where: { connectionId: id, month: { in: months } }, select: { month: true, sku: true, asin: true, lost: true, found: true, damaged: true, disposed: true } }),
    catalogue(id),
    prisma.amazonSpJob.findFirst({ where: { connectionId: id, specKey: 'reimbursements', status: 'SAVED' }, select: { id: true } }),
    prisma.brandCase.findMany({ where: { clientId }, take: 2000, select: { caseId: true, subject: true, showClient: true, raisedById: true, platform: true } }),
  ]);
  // A reimbursement is the team's win when Amazon's list carries the number of a case the team raised for this client.
  const amazonCases = teamCases.filter((c) => /amazon/i.test(c.platform) && caseKey(c.caseId).length >= 6);
  const people = amazonCases.length ? await prisma.user.findMany({ where: { id: { in: [...new Set(amazonCases.map((c) => c.raisedById))] } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const raised = new Map<string, RaisedCase>(amazonCases.map((c) => [caseKey(c.caseId), { subject: c.showClient ? c.subject : null, by: nameOf.get(c.raisedById) ?? null }]));
  const paid = pay.filter((l) => bucketOf(l) === 'reimbursements').map((l) => ({ sku: l.sku, description: /^(transaction)?total|amount$/i.test(l.description) ? l.amountType : l.description, amount: l._sum.amount ?? 0 }));
  const sum = reimburseOf(paid, since.filter((c) => c.date >= range.from && c.date <= range.to), ledger, since, raised);
  const names: ReimburseView['names'] = {};
  for (const sku of [...sum.cases.map((c) => c.sku), ...sum.missing.map((m) => m.sku)]) if (sku) names[sku] = cat.bySku.get(sku)?.name ?? null;
  return { ...sum, range, names, months, ledgerMonths: [...new Set(ledger.map((l) => l.month))].sort(), listed: !!any };
}
