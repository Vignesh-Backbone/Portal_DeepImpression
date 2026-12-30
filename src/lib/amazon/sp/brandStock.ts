/**
 * The morning stock file of a brand, made from Desk's own Amazon data (30 Dec 2026, so the Kwick stock call can stop).
 *
 * Product actions and the client page's stock table were worked out from "<brand>_stock_<date>.json", which a morning
 * run made from Kwick Metrics. For a seller account connected to Desk the same rows are made here: listings and
 * Amazon's stock count as Desk read them, and units sold from Desk's own orders. The ads figures stay with the file.
 *
 * Known gaps against the Kwick file: Desk's count has one "reserved" figure (stock being moved between warehouses is
 * inside it, not apart), and days in stock are only known from the day Desk began counting; before that a product is
 * taken as in stock for as far back as Desk holds orders.
 */
import { prisma } from '@/lib/prisma';
import type { StockRow } from '@/lib/productActions';
import { mapped, ordersFrom } from './brandFeed';
import { isCustomerOrder, orderState } from './view/shape';

export const WINDOWS = [30, 60, 90, 180];
const shift = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const isFba = (channel: string | null | undefined) => /amazon|afn|fba/i.test(channel ?? '');

export interface Listing { sku: string; asin: string | null; name: string | null; price: number | null; mfnQty: number | null; status: string | null; channel: string | null }
export interface Count { sku: string; asin: string | null; fulfillable: number; reserved: number; inbound: number }
export interface Sold { date: string; sku: string; qty: number }

/**
 * One row per SKU. `today` is the store's day; a window ends yesterday. `since` is the first day Desk holds orders for:
 * a window reaching back before it is only as long as the days Desk has. `empty` are the days a SKU was counted at zero.
 */
export function stockRows(listings: Listing[], counts: Count[], sold: Sold[], today: string, since: string | null, empty: Map<string, Set<string>> = new Map()): StockRow[] {
  const count = new Map(counts.map((c) => [c.sku, c])), listed = new Map(listings.map((l) => [l.sku, l]));
  const units = new Map<string, number[]>();
  for (const s of sold) {
    const age = daysApart(s.date, today);
    if (age < 1) continue;
    const u = units.get(s.sku) ?? WINDOWS.map(() => 0);
    WINDOWS.forEach((w, i) => { if (age <= w) u[i] += s.qty; });
    units.set(s.sku, u);
  }
  const held = since ? Math.max(0, daysApart(since, today)) : Infinity;
  const out: StockRow[] = [];
  for (const sku of new Set([...listed.keys(), ...count.keys()])) {
    const l = listed.get(sku), c = count.get(sku), fba = l ? isFba(l.channel) : true, gone = empty.get(sku);
    const inStock = WINDOWS.map((w) => {
      const span = Math.min(w, held);
      let out = 0;
      if (fba && gone) for (const d of gone) { const age = daysApart(d, today); if (age >= 1 && age <= span) out++; }
      return Math.max(0, span - out);
    });
    out.push({
      sku, asin: l?.asin || c?.asin || sku, name: l?.name || sku, active: /^active$/i.test(l?.status ?? ''), fba, price: l?.price ?? 0,
      available: fba ? c?.fulfillable ?? 0 : 0, transfer: 0, reserved: fba ? c?.reserved ?? 0 : 0, inbound: fba ? c?.inbound ?? 0 : 0, research: 0, fbm: fba ? 0 : l?.mfnQty ?? 0,
      units: units.get(sku) ?? WINDOWS.map(() => 0), inStock,
    });
  }
  return out;
}

const DOMAIN: Record<string, string> = { IN: 'amazon.in', AE: 'amazon.ae', US: 'amazon.com', UK: 'amazon.co.uk', SA: 'amazon.sa' };
export interface OwnStock { marketplace: string; now: { runDate: string; rows: StockRow[] }; earlier: { runDate: string; rows: StockRow[] } | null }

/** Per brand with a connected seller account: today's rows from the newest count (at most 3 days old), and the count of about a week before it, if Desk has one. */
export async function loadSpStockFiles(today: string, now = new Date()): Promise<Map<string, OwnStock>> {
  const out = new Map<string, OwnStock>();
  for (const c of await mapped(now)) {
    if (c.vendor) continue;
    const last = await prisma.amazonSpStock.findFirst({ where: { connectionId: c.id, kind: 'F' }, orderBy: { date: 'desc' }, select: { date: true } });
    if (!last || last.date < shift(today, -3)) continue;
    const since = await ordersFrom(c.id), back = shift(today, -180);
    const [history, listings, lines] = await Promise.all([
      prisma.amazonSpStock.findMany({ where: { connectionId: c.id, kind: 'F', date: { gte: shift(today, -180) } }, take: 200_000, select: { date: true, sku: true, asin: true, fulfillable: true, reserved: true, inbound: true } }),
      prisma.amazonSpProduct.findMany({ where: { connectionId: c.id }, select: { sku: true, asin: true, name: true, price: true, mfnQty: true, status: true, channel: true } }),
      // only the days Desk holds in full: stray older orders would count as sales of a window that is not that long
      prisma.amazonSpOrderLine.findMany({ where: { connectionId: c.id, date: { gte: since && since > back ? since : back, lt: today } }, take: 200_000, select: { date: true, sku: true, qty: true, status: true, salesChannel: true } }),
    ]);
    const sold = lines.filter((l) => l.qty > 0 && orderState(l.status) !== 'Cancelled' && isCustomerOrder(l.salesChannel));
    const empty = new Map<string, Set<string>>();
    for (const h of history) if (h.fulfillable <= 0) empty.set(h.sku, (empty.get(h.sku) ?? new Set<string>()).add(h.date));
    const rows = stockRows(listings, history.filter((h) => h.date === last.date), sold, today, since, empty);
    if (!rows.length) continue;
    // the count of 6 to 12 days before the newest, the nearest to a week: only "held up then as well" is read from it
    const before = [...new Set(history.map((h) => h.date))].filter((d) => { const age = daysApart(d, last.date); return age >= 6 && age <= 12; }).sort().pop();
    const had = out.get(c.slug);
    out.set(c.slug, {
      marketplace: DOMAIN[c.country] ?? '',
      now: { runDate: last.date, rows: [...(had?.now.rows ?? []), ...rows] },
      earlier: before ? { runDate: before, rows: [...(had?.earlier?.rows ?? []), ...stockRows(listings, history.filter((h) => h.date === before), [], today, null)] } : had?.earlier ?? null,
    });
  }
  return out;
}
