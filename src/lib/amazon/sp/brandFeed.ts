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

export interface SpLine { date: string; sku: string; revenue: number; units: number; orders: number | '' }
/** One account's figures. `days`, when given, are the only days it speaks for (Vendor data arrives days late). */
export interface SpFeed { slug: string; portal: string; from: string; to: string; days?: Set<string>; lines: SpLine[] }

export const SKU_HEAD = ['date', 'portal', 'sku', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit'];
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

  const out = new Map<string, Rec>();
  for (const r of kwick) {
    const date = day(r.date), portal = String(r.portal ?? '').trim(), sku = clean(r.sku);
    if (date.length !== 10 || !portal || !sku || !covered(date, portal)) continue;
    out.set(`${date}|${portal}|${sku}`, { ...r, date, portal, sku, revenue: 0, units: 0, orders: portal === VENDOR_PORTAL ? '' : 0 });
  }
  for (const f of feeds) for (const l of f.lines) {
    if (!covers(f, l.date)) continue;
    const k = `${l.date}|${f.portal}|${l.sku}`, had = out.get(k);
    const base: Rec = had ?? { date: l.date, portal: f.portal, sku: l.sku, ad_spend: 0, ad_sales: 0, net_profit: '' };
    const n = (v: unknown) => (typeof v === 'number' ? v : 0);
    out.set(k, { ...base, revenue: round2(n(base.revenue) + l.revenue), units: n(base.units) + l.units, orders: l.orders === '' ? '' : n(base.orders) + l.orders });
  }
  return [...out.values()];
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
    const own = f.days ?? new Set(f.lines.map((l) => l.date));
    const days = new Set<string>([...own].filter((d) => mine.has(d) || d > last));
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

export interface OrderSum { date: string; sku: string; orderId: string; qty: number; price: number }
/** Order lines added up per day and SKU. A line with no price yet (a pending order) is valued at the product's listed price. */
export function sellerLines(orders: OrderSum[], listed: Map<string, number>): SpLine[] {
  const m = new Map<string, { date: string; sku: string; revenue: number; units: number; ids: Set<string> }>();
  for (const o of orders) {
    if (o.qty <= 0) continue;
    const k = `${o.date}|${o.sku}`, e = m.get(k) ?? { date: o.date, sku: o.sku, revenue: 0, units: 0, ids: new Set<string>() };
    e.units += o.qty; e.revenue += o.price > 0 ? o.price : (listed.get(o.sku) ?? 0) * o.qty; e.ids.add(o.orderId);
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ date: e.date, sku: e.sku, revenue: round2(e.revenue), units: e.units, orders: e.ids.size }));
}

// ── reading Desk's own data ──────────────────────────────────────────────────────────────────────────────────────────

const shift = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };

async function mapped(now: Date, only?: string) {
  const all = await prisma.amazonSellerConnection.findMany({ select: { id: true, sellingPartnerId: true, country: true, accountType: true, dataSyncedAt: true } });
  return all.flatMap((c) => {
    const slug = SP_BRANDS[`${c.sellingPartnerId}|${c.country}`], portal = portalOf(c.accountType, c.country);
    if (!slug || !portal || (only && slug !== only)) return [];
    if (!c.dataSyncedAt || now.getTime() - c.dataSyncedAt.getTime() > STALE_HOURS * 3600e3) return [];
    return [{ id: c.id, slug, portal, vendor: c.accountType === 'vendor' }];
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
      feeds.push({ slug: c.slug, portal: c.portal, from: since, to, days, lines: rows.filter((r) => r.asin && r.asin !== '*').map((r) => ({ date: r.date, sku: r.asin, revenue: round2(r.revenue), units: r.units, orders: '' as const })) });
      continue;
    }
    const first = await prisma.amazonSpOrderLine.findFirst({ where: { connectionId: c.id }, orderBy: { date: 'asc' }, select: { date: true } });
    if (!first) continue;
    const from = first.date > since ? first.date : since;
    if (from > to) continue;
    const [lines, products] = await Promise.all([
      prisma.amazonSpOrderLine.findMany({ where: { connectionId: c.id, date: { gte: from, lte: to } }, take: 200_000, select: { date: true, sku: true, orderId: true, qty: true, price: true, status: true, salesChannel: true } }),
      prisma.amazonSpProduct.findMany({ where: { connectionId: c.id }, select: { sku: true, price: true } }),
    ]);
    const listed = new Map(products.filter((p) => p.price != null && p.price > 0).map((p) => [p.sku, p.price as number]));
    const orders = lines.filter((l) => orderState(l.status) !== 'Cancelled' && isCustomerOrder(l.salesChannel));
    feeds.push({ slug: c.slug, portal: c.portal, from, to, lines: sellerLines(orders, listed) });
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
