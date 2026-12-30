/**
 * Sales and stock for the internal brand pages, from Desk's own Amazon pulls (Vineeth, 28 Dec 2026).
 *
 * The brand pages are built from daily files a morning run makes from Kwick Metrics. For an account that is connected
 * to Desk, its sales, units, orders and stock now come from Desk's own data instead, laid over those files line by
 * line. Ad spend, ad sales and net profit have no other source yet, so they are kept from the Kwick file.
 *
 * The maths here has no database in it, so it can be tested on its own; `loadSpFeeds` and `loadSpStock` read the data.
 */
import { prisma } from '@/lib/prisma';
import { isCustomerOrder, orderState } from './view/shape';
import { BUCKETS, bucketOf, type PayLine } from './view/profit';

/** Which brand page a connected account feeds: Amazon's id for the account and its country, to the brand's name in the files. */
export const SP_BRANDS: Record<string, string> = {
  'A3OQ7ECDXA94UT|IN': 'fregor',
  'A2GKE1O5AY48HX|IN': 'bsy-india',
  'A2BR5VJG7E5OUB|US': 'bsy-noni',
  'A217OHILGNORHT|IN': 'fulva',
  'A1F4MER9W3A6G4|IN': 'meghas',
  'A1OEFWUIZBF779|IN': 'brita',
  'amzn1.vg.10734422|IN': 'brita',
  'amzn1.vg.9812052|IN': 'lenyes',
};

export const VENDOR_PORTAL = 'Amazon Vendor (1P)';
const SELLER_PORTAL: Record<string, string> = { IN: 'Amazon.in', AE: 'Amazon.ae', US: 'Amazon.com', UK: 'Amazon.co.uk', SA: 'Amazon.sa' };
/** The name an account's rows carry in the daily files. */
export const portalOf = (kind: string, country: string): string | null => (kind === 'vendor' ? VENDOR_PORTAL : SELLER_PORTAL[country] ?? null);

/** An account that has not been read for this long is left to the Kwick file. */
export const STALE_HOURS = 36;

/**
 * What Desk itself knows about a line's money, from Amazon's orders and payout statements (30 Dec 2026, so the Kwick
 * product call can stop): tax inside the price, promotions, Amazon's fees, cost of goods, and refunds paid that day.
 */
export interface Own { tax: number; promo: number; fees: number; cost: number; refunds: number; refundTax: number; refundUnits: number }
export interface SpLine { date: string; sku: string; revenue: number; units: number; orders: number | ''; own?: Own }
/**
 * One account's figures. `days`, when given, are the only days it speaks for (Vendor data arrives days late).
 * `profit`: its lines carry `own`, so net profit and the daily profit rows are worked out here, not taken from the files.
 * `known` are the names its products go by in the files (SKU, or ASIN for a Vendor account); `alias` leads from an ASIN
 * to the SKU it is sold under. An ads line of the files that names a product another way is moved to the right line.
 */
export interface SpFeed { slug: string; portal: string; from: string; to: string; days?: Set<string>; lines: SpLine[]; profit?: boolean; known?: Set<string>; alias?: Map<string, string> }

export const SKU_HEAD = ['date', 'portal', 'sku', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit'];
export const PNL_HEAD = ['date', 'gross_sales', 'refunds', 'net_sales', 'amazon_fees', 'promotions', 'ad_spend', 'product_cost', 'net_profit', 'net_units'];
type Rec = Record<string, unknown>;
const day = (v: unknown) => String(v ?? '').slice(0, 10);
const clean = (v: unknown) => String(v ?? '').replace(/^"+|"+$/g, '').replace(/^SKU:/i, '').trim();
const round2 = (n: number) => Math.round(n * 100) / 100;

const covers = (f: SpFeed, date: string) => date >= f.from && date <= f.to && (!f.days || f.days.has(date));

/**
 * The lines of one brand for the days Desk's own data covers: sales, units and orders from Desk, ad spend, ad sales
 * and net profit from the Kwick line of the same day, portal and SKU. A Kwick line Desk has no sale for keeps its ads
 * and profit and shows no sale, so nothing is counted twice. Days Desk does not cover are not returned: they stay as they are.
 * `kwick` is in the order the files were saved (a later line for the same thing wins).
 */
export function overlayRows(kwick: Rec[], feeds: SpFeed[]): Rec[] {
  if (!feeds.length) return [];
  const byPortal = new Map<string, SpFeed[]>();
  for (const f of feeds) byPortal.set(f.portal, [...(byPortal.get(f.portal) ?? []), f]);
  const covered = (date: string, portal: string) => (byPortal.get(portal) ?? []).some((f) => covers(f, date));
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const blank = (date: string, portal: string, sku: string): Rec => ({ date, portal, sku, revenue: 0, units: 0, orders: portal === VENDOR_PORTAL ? '' : 0, ad_spend: 0, ad_sales: 0, net_profit: '' });

  const out = new Map<string, Rec>(), adsOnly = new Set<string>();
  for (const r of kwick) {
    const date = day(r.date), portal = String(r.portal ?? '').trim(), sku = clean(r.sku);
    if (date.length !== 10 || !portal || !sku || !covered(date, portal)) continue;
    const k = `${date}|${portal}|${sku}`;
    if (!n(r.revenue) && !n(r.units)) adsOnly.add(k); else adsOnly.delete(k);
    out.set(k, { ...r, date, portal, sku, revenue: 0, units: 0, orders: portal === VENDOR_PORTAL ? '' : 0 });
  }
  // a line of the files with ads and no sale, named by its ASIN: its ads go to the line of the SKU sold under that ASIN
  for (const k of adsOnly) {
    const r = out.get(k)!, date = String(r.date), portal = String(r.portal), sku = String(r.sku);
    const to = placeOf(feeds, portal, sku);
    if (!to || (to.portal === portal && to.sku === sku)) continue;
    const k2 = `${date}|${to.portal}|${to.sku}`, at = out.get(k2) ?? blank(date, to.portal, to.sku);
    out.set(k2, { ...at, ad_spend: round2(n(at.ad_spend) + n(r.ad_spend)), ad_sales: round2(n(at.ad_sales) + n(r.ad_sales)) });
    out.delete(k);
  }
  const own = new Map<string, Own>();
  for (const f of feeds) for (const l of f.lines) {
    if (!covers(f, l.date)) continue;
    const k = `${l.date}|${f.portal}|${l.sku}`, base = out.get(k) ?? blank(l.date, f.portal, l.sku);
    out.set(k, { ...base, revenue: round2(n(base.revenue) + l.revenue), units: n(base.units) + l.units, orders: l.orders === '' ? '' : n(base.orders) + l.orders });
    if (l.own) own.set(k, addOwn(own.get(k), l.own));
  }
  // an account whose profit Desk works out itself: every line of its days gets Desk's figure, ads taken off
  for (const [k, r] of out) {
    const date = String(r.date), portal = String(r.portal);
    if (!(byPortal.get(portal) ?? []).some((f) => f.profit && covers(f, date))) continue;
    const o = own.get(k) ?? ZERO;
    out.set(k, { ...r, net_profit: round2(beforeAds(n(r.revenue), o) - n(r.ad_spend)), [OWN]: o });
  }
  return [...out.values()];
}

const OWN = '_own';
const ZERO: Own = { tax: 0, promo: 0, fees: 0, cost: 0, refunds: 0, refundTax: 0, refundUnits: 0 };
const addOwn = (a: Own | undefined, b: Own): Own => (a ? { tax: a.tax + b.tax, promo: a.promo + b.promo, fees: a.fees + b.fees, cost: a.cost + b.cost, refunds: a.refunds + b.refunds, refundTax: a.refundTax + b.refundTax, refundUnits: a.refundUnits + b.refundUnits } : b);
/** What a line leaves before ads: the sale without its tax, less promotions, Amazon's fees, cost of goods and refunds (without their tax). */
export const beforeAds = (revenue: number, o: Own) => revenue - o.tax - o.promo - o.fees - o.cost - (o.refunds - o.refundTax);

/** Where an ads-only line of the files belongs on its own account: where it is when the account knows the name, else the SKU of that ASIN. */
function placeOf(feeds: SpFeed[], portal: string, sku: string): { portal: string; sku: string } | null {
  const mine = feeds.filter((f) => f.portal === portal);
  for (const f of mine) if (f.known?.has(sku)) return { portal, sku };
  for (const f of mine) { const a = f.alias?.get(sku); if (a) return { portal, sku: a }; }
  return null;
}

/**
 * The daily profit rows of one brand's seller account, from lines `overlayRows` made (in the layout of the files'
 * DB_PnL_Daily): sales, refunds, fees, promotions, ads, cost and profit. Null for a brand with no seller account
 * read here: its rows stay as the files have them.
 */
export function pnlTab(rows: Rec[], feeds: SpFeed[]): unknown[][] | null {
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const sellers = new Set(feeds.filter((f) => f.profit).map((f) => f.portal));
  const days = new Map<string, { gross: number; refunds: number; fees: number; promo: number; ads: number; cost: number; net: number; units: number; back: number }>();
  for (const r of rows) {
    const o = r[OWN] as Own | undefined;
    if (!o || !sellers.has(String(r.portal))) continue;
    const d = days.get(String(r.date)) ?? { gross: 0, refunds: 0, fees: 0, promo: 0, ads: 0, cost: 0, net: 0, units: 0, back: 0 };
    d.gross += n(r.revenue); d.ads += n(r.ad_spend); d.units += n(r.units); d.net += n(r.net_profit);
    d.refunds += o.refunds; d.fees += o.fees; d.promo += o.promo; d.cost += o.cost; d.back += o.refundUnits;
    days.set(String(r.date), d);
  }
  if (!days.size) return null;
  return [PNL_HEAD, ...[...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) =>
    [date, round2(d.gross), round2(d.refunds), round2(d.gross - d.refunds), round2(d.fees), round2(d.promo), round2(d.ads), round2(d.cost), round2(d.net), d.units - d.back])];
}

/**
 * For a page that has older days built into it: Desk speaks only for the days the files hold lines for on that portal,
 * and for any day after the files' last one. Older days keep the page's own figures (with their ads).
 */
export function daysOfFiles(feeds: SpFeed[], kwick: Rec[]): SpFeed[] {
  const have = new Map<string, Set<string>>();
  for (const r of kwick) { const d = day(r.date), p = String(r.portal ?? '').trim(); if (d.length === 10 && p) have.set(p, (have.get(p) ?? new Set<string>()).add(d)); }
  return feeds.map((f) => {
    const mine = have.get(f.portal) ?? new Set<string>(), last = [...mine].sort().pop() ?? '';
    const own = f.days ?? new Set(f.lines.map((l) => l.date)), first = [...mine].sort()[0] ?? '';
    // from the files' first day on: a day with sales and no line in the files (no ads ran) is still Desk's to tell
    const days = new Set<string>([...own].filter((d) => (f.days ? mine.has(d) || d > last : d >= first)));
    // a seller day with no order at all still counts once the files hold it
    if (!f.days) for (const d of mine) if (d >= f.from && d <= f.to) days.add(d);
    return { ...f, days };
  });
}

/** Rows laid out under a file's own column names, so they sit beside the file's rows. Null when the file has no place for them. */
export function toTab(head: unknown[], rows: Rec[]): unknown[][] | null {
  const cols = head.map(String);
  if (!['date', 'portal', 'sku', 'revenue', 'units'].every((c) => cols.includes(c))) return null;
  return [head, ...rows.map((r) => cols.map((c) => r[c] ?? ''))];
}

/** The later of the first order day and the day the first orders pull started from: the first day whose orders Desk holds in full. */
export function fullFrom(firstOrder: string | null | undefined, firstPull: string | null | undefined): string | null {
  if (!firstOrder) return null;
  return firstPull && firstPull > firstOrder ? firstPull : firstOrder;
}

/**
 * The first day Desk holds every order of. The first pull reaches a month back, and it also brings older orders that changed
 * in that month (a late return, a refund): those are a few stray lines, not the sales of their day, so they do not count.
 */
export async function ordersFrom(connectionId: string): Promise<string | null> {
  const [line, job] = await Promise.all([
    prisma.amazonSpOrderLine.findFirst({ where: { connectionId }, orderBy: { date: 'asc' }, select: { date: true } }),
    prisma.amazonSpJob.findFirst({ where: { connectionId, specKey: 'orders', status: 'SAVED' }, orderBy: { startDate: 'asc' }, select: { startDate: true } }),
  ]);
  return fullFrom(line?.date, job?.startDate);
}

/** One brand's rows of a tab from a list of files, oldest first, as records. */
export function recordsOf(tabs: unknown[], name = 'DB_SkuDaily'): { head: unknown[] | null; rows: Rec[] } {
  let head: unknown[] | null = null;
  const rows: Rec[] = [];
  for (const t of tabs) {
    const tab = (t as Record<string, unknown> | null)?.[name];
    if (!Array.isArray(tab) || !Array.isArray(tab[0])) continue;
    head = tab[0] as unknown[];
    const cols = head.map(String);
    for (const r of tab.slice(1)) if (Array.isArray(r)) rows.push(Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  }
  return { head, rows };
}

export interface OrderSum { date: string; sku: string; orderId: string; qty: number; price: number; tax?: number; promo?: number }
interface DaySku { date: string; sku: string; revenue: number; units: number; ids: Set<string>; tax: number; promo: number; guessed: number; /** sales whose line names no tax */ untaxed: number; /** sales whose line names its tax */ taxed: number }
function byDaySku(orders: OrderSum[], listed: Map<string, number>): DaySku[] {
  const m = new Map<string, DaySku>();
  for (const o of orders) {
    if (o.qty <= 0) continue;
    const k = `${o.date}|${o.sku}`, e = m.get(k) ?? { date: o.date, sku: o.sku, revenue: 0, units: 0, ids: new Set<string>(), tax: 0, promo: 0, guessed: 0, untaxed: 0, taxed: 0 };
    const value = o.price > 0 ? o.price : (listed.get(o.sku) ?? 0) * o.qty;
    e.units += o.qty; e.revenue += value; e.ids.add(o.orderId); e.tax += o.tax ?? 0; e.promo += o.promo ?? 0;
    if (!(o.price > 0)) e.guessed += value;
    if ((o.tax ?? 0) > 0) e.taxed += value; else e.untaxed += value;
    m.set(k, e);
  }
  return [...m.values()];
}
/** Order lines added up per day and SKU. A line with no price yet (a pending order) is valued at the product's listed price. */
export function sellerLines(orders: OrderSum[], listed: Map<string, number>): SpLine[] {
  return byDaySku(orders, listed).map((e) => ({ date: e.date, sku: e.sku, revenue: round2(e.revenue), units: e.units, orders: e.ids.size }));
}

/**
 * What Amazon has been charging, from the payout statements of the last months: per unit for each SKU, and as a share
 * of sales (without tax) for a SKU not seen there and for charges that name no product (courier, storage). Ads are
 * left out: they are counted from the ads figures. Used to put a fee on orders Amazon has not paid out yet.
 */
export interface FeeRates { perUnit: Map<string, number>; share: number; shared: number }
export function feeRates(lines: PayLine[]): FeeRates {
  const units = new Map<string, number>(), fees = new Map<string, number>();
  let sales = 0, skuFees = 0, shared = 0;
  for (const l of lines) {
    const b = bucketOf(l);
    if (b === 'sales') { sales += l.amount; if (l.sku) units.set(l.sku, (units.get(l.sku) ?? 0) + l.qty); continue; }
    if (BUCKETS[b].group !== 'charges' || b === 'ads') continue;
    if (l.sku) { fees.set(l.sku, (fees.get(l.sku) ?? 0) - l.amount); skuFees -= l.amount; } else shared -= l.amount;
  }
  const perUnit = new Map<string, number>();
  for (const [sku, f] of fees) { const u = units.get(sku) ?? 0; if (u > 0) perUnit.set(sku, Math.max(0, f / u)); }
  return { perUnit, share: sales > 0 ? Math.max(0, skuFees / sales) : 0, shared: sales > 0 ? Math.max(0, shared / sales) : 0 };
}

/**
 * The part of a customer's price that is tax, from the payout statements: per SKU, and for the account as a whole.
 * Amazon's order report names no tax on orders it ships itself (FBA) in stores whose prices include tax; the payout does.
 */
export interface TaxShares { bySku: Map<string, number>; all: number | null }
export function taxShares(lines: PayLine[]): TaxShares {
  const m = new Map<string, { price: number; tax: number }>();
  let price = 0, tax = 0;
  for (const l of lines) {
    if (!/^order$/i.test(l.txType.trim()) || !/^itemprice$/i.test(l.amountType.trim())) continue;
    const d = l.description.trim(), isTax = /^(product )?tax$/i.test(d);
    if (!isTax && !/^principal$/i.test(d)) continue;
    if (isTax) tax += l.amount; else price += l.amount;
    if (!l.sku) continue;
    const e = m.get(l.sku) ?? { price: 0, tax: 0 };
    if (isTax) e.tax += l.amount; else e.price += l.amount;
    m.set(l.sku, e);
  }
  const share = (p: number, t: number) => Math.min(0.5, Math.max(0, t / (p + t)));
  const bySku = new Map<string, number>();
  for (const [sku, e] of m) if (e.price > 0) bySku.set(sku, share(e.price, e.tax));
  return { bySku, all: price > 0 ? share(price, tax) : null };
}

export interface RefundSum { date: string; sku: string; amount: number; tax: number; count: number }
/** Refunds in the payout statements, per posted day and SKU: the money returned (with its tax), the tax in it, and how many. */
export function refundsOf(lines: (PayLine & { date: string })[]): RefundSum[] {
  const m = new Map<string, RefundSum>();
  for (const l of lines) {
    if (!/^refund$/i.test(l.txType.trim()) || !/^itemprice$/i.test(l.amountType.trim())) continue;
    const sku = l.sku || 'REFUNDS', k = `${l.date}|${sku}`, e = m.get(k) ?? { date: l.date, sku, amount: 0, tax: 0, count: 0 };
    e.amount -= l.amount;
    if (/tax/i.test(l.description)) e.tax -= l.amount; else if (/principal/i.test(l.description)) e.count += 1;
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ ...e, amount: round2(e.amount), tax: round2(e.tax) }));
}

/**
 * A seller account's lines with what Desk knows of their money. `taxInPrice`: the store's prices include tax (every
 * store but the US one). An order whose line names no tax (Amazon ships it, or it has no price yet) carries the tax share
 * its SKU shows in the payouts, else the account's there, else that of the orders that do name it. A SKU with no cost counts none.
 */
export function ownLines(orders: OrderSum[], listed: Map<string, number>, rates: FeeRates, costs: Map<string, number>, refunds: RefundSum[], taxInPrice: boolean, taxes?: TaxShares): SpLine[] {
  const days = byDaySku(orders, listed);
  const named = days.reduce((t, e) => t + e.taxed, 0), fallback = taxes?.all ?? (named > 0 ? days.reduce((t, e) => t + e.tax, 0) / named : 0);
  const out: SpLine[] = days.map((e) => {
    const tax = taxInPrice ? e.tax + e.untaxed * (taxes?.bySku.get(e.sku) ?? fallback) : 0, net = e.revenue - tax, per = rates.perUnit.get(e.sku);
    const fees = (per != null ? per * e.units : rates.share * net) + rates.shared * net;
    return { date: e.date, sku: e.sku, revenue: round2(e.revenue), units: e.units, orders: e.ids.size, own: { tax: round2(tax), promo: round2(e.promo), fees: round2(fees), cost: round2((costs.get(e.sku) ?? 0) * e.units), refunds: 0, refundTax: 0, refundUnits: 0 } };
  });
  for (const r of refunds) out.push({ date: r.date, sku: r.sku, revenue: 0, units: 0, orders: 0, own: { ...ZERO, refunds: r.amount, refundTax: r.tax, refundUnits: r.count } });
  return out;
}

// ── reading Desk's own data ──────────────────────────────────────────────────────────────────────────────────────────

/** How far back payout statements are read to learn what Amazon charges per unit. */
const FEE_DAYS = 90;
const shift = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };

export async function mapped(now: Date, only?: string) {
  const all = await prisma.amazonSellerConnection.findMany({ select: { id: true, sellingPartnerId: true, country: true, accountType: true, dataSyncedAt: true } });
  return all.flatMap((c) => {
    const slug = SP_BRANDS[`${c.sellingPartnerId}|${c.country}`], portal = portalOf(c.accountType, c.country);
    if (!slug || !portal || (only && slug !== only)) return [];
    if (!c.dataSyncedAt || now.getTime() - c.dataSyncedAt.getTime() > STALE_HOURS * 3600e3) return [];
    return [{ id: c.id, slug, portal, vendor: c.accountType === 'vendor', country: c.country }];
  });
}

/** Every mapped account's figures from `since` up to yesterday (`today` is the Indian calendar day). `only` reads one brand. */
export async function loadSpFeeds(since: string, today: string, only?: string, now = new Date()): Promise<SpFeed[]> {
  const to = shift(today, -1);
  if (since > to) return [];
  const feeds: SpFeed[] = [];
  for (const c of await mapped(now, only)) {
    if (c.vendor) {
      const rows = await prisma.amazonSpDaily.findMany({ where: { connectionId: c.id, kind: 'VS', date: { gte: since, lte: to } }, select: { date: true, asin: true, units: true, revenue: true } });
      if (!rows.length) continue;
      const days = new Set(rows.map((r) => r.date));
      const lines = rows.filter((r) => r.asin && r.asin !== '*').map((r) => ({ date: r.date, sku: r.asin, revenue: round2(r.revenue), units: r.units, orders: '' as const }));
      feeds.push({ slug: c.slug, portal: c.portal, from: since, to, days, lines, known: new Set(lines.map((l) => l.sku)) });
      continue;
    }
    const first = await ordersFrom(c.id);
    if (!first) continue;
    const from = first > since ? first : since;
    if (from > to) continue;
    const [lines, products, paid, refunded, costRows] = await Promise.all([
      prisma.amazonSpOrderLine.findMany({ where: { connectionId: c.id, date: { gte: from, lte: to } }, take: 200_000, select: { date: true, sku: true, orderId: true, qty: true, price: true, tax: true, promo: true, status: true, salesChannel: true } }),
      prisma.amazonSpProduct.findMany({ where: { connectionId: c.id }, select: { sku: true, asin: true, price: true, status: true } }),
      // what Amazon charged in the payouts of the last 90 days, added up in the database
      prisma.amazonSpSettlementLine.groupBy({ by: ['sku', 'txType', 'amountType', 'description'], where: { connectionId: c.id, date: { gte: shift(today, -FEE_DAYS), lte: to } }, _sum: { amount: true, qty: true } }),
      prisma.amazonSpSettlementLine.findMany({ where: { connectionId: c.id, date: { gte: from, lte: to }, txType: 'Refund' }, take: 50_000, select: { date: true, sku: true, txType: true, amountType: true, description: true, amount: true, qty: true } }),
      prisma.amazonSpCost.findMany({ where: { connectionId: c.id }, orderBy: { updatedAt: 'asc' }, select: { sku: true, cost: true } }),
    ]);
    const listed = new Map(products.filter((p) => p.price != null && p.price > 0).map((p) => [p.sku, p.price as number]));
    const orders = lines.filter((l) => orderState(l.status) !== 'Cancelled' && isCustomerOrder(l.salesChannel));
    const pay = paid.map((g) => ({ sku: g.sku, txType: g.txType, amountType: g.amountType, description: g.description, amount: g._sum.amount ?? 0, qty: g._sum.qty ?? 0 }));
    const rates = feeRates(pay);
    // an ASIN leads to the SKU that is live, else to the first one listed
    const alias = new Map<string, string>();
    for (const p of [...products].sort((a, b) => Number(/^active$/i.test(b.status ?? '')) - Number(/^active$/i.test(a.status ?? '')))) if (p.asin && !alias.has(p.asin)) alias.set(p.asin, p.sku);
    feeds.push({
      slug: c.slug, portal: c.portal, from, to, profit: true, alias, known: new Set([...products.map((p) => p.sku), ...orders.map((l) => l.sku)]),
      lines: ownLines(orders, listed, rates, new Map(costRows.map((r) => [r.sku, r.cost])), refundsOf(refunded), c.country !== 'US', taxShares(pay)),
    });
  }
  return feeds;
}

/** Stock at Amazon's warehouses per brand, by seller SKU and by ASIN, from the newest count of each mapped seller account (at most 3 days old). */
export async function loadSpStock(today: string, now = new Date()): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  for (const c of await mapped(now)) {
    if (c.vendor) continue;
    const last = await prisma.amazonSpStock.findFirst({ where: { connectionId: c.id, kind: 'F' }, orderBy: { date: 'desc' }, select: { date: true } });
    if (!last || last.date < shift(today, -3)) continue;
    const rows = await prisma.amazonSpStock.findMany({ where: { connectionId: c.id, kind: 'F', date: last.date }, select: { sku: true, asin: true, fulfillable: true } });
    const stock = out.get(c.slug) ?? new Map<string, number>(), byAsin = new Map<string, number>();
    for (const r of rows) { stock.set(r.sku, r.fulfillable); if (r.asin) byAsin.set(r.asin, (byAsin.get(r.asin) ?? 0) + r.fulfillable); }
    for (const [asin, n] of byAsin) if (!stock.has(asin)) stock.set(asin, n);
    if (rows.length) out.set(c.slug, stock);
  }
  return out;
}
