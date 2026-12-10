/**
 * The Daily dispatch dashboard, worked out from the sheet rows: what went out today / this week / this month / ever,
 * per channel and billing company, which products sold, a 30-day trend, and where the pulled Website orders are now
 * (from Shiprocket's courier status). Taken-back entries never count. No customer detail is kept or shown.
 * No network here, so it can be tested on its own.
 */
import type { DailyDispatch } from '@/lib/wms/pool';
import type { Draft } from '@/lib/wms/orderSync';

const DAY = 86_400_000;
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** yyyy-MM-dd plus n days (n may be negative). */
export const addDays = (d: string, n: number) => toDay(toTime(d) + n * DAY);
/** Whole days from a to b. */
export const daysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);
/** The Monday of the week d falls in. */
export const weekStart = (d: string) => addDays(d, -((new Date(toTime(d)).getUTCDay() + 6) % 7));
export const monthStart = (d: string) => `${d.slice(0, 8)}01`;
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
/** An entry's number: DD-2612-0007/2 -> DD-2612-0007 (the lines of one entry share its order count). */
const entryOf = (id: string) => id.split('/')[0];

export const NO_ENTITY = 'Not set';

export interface Tally { units: number; orders: number }
export interface Period { key: 'today' | 'week' | 'month' | 'all'; label: string; from: string; units: number; orders: number; byChannel: Record<string, Tally>; byEntity: Record<string, Tally> }

const live = (ds: DailyDispatch[]) => ds.filter((d) => !d.reversed && isDay(d.date));

/** Units and orders in a set of dispatches, per channel and billing company. Orders are counted once per entry. */
function tally(ds: DailyDispatch[]): Omit<Period, 'key' | 'label' | 'from'> {
  const out = { units: 0, orders: 0, byChannel: {} as Record<string, Tally>, byEntity: {} as Record<string, Tally> };
  const seen = new Set<string>();
  for (const d of ds) {
    const c = (out.byChannel[d.channel] ??= { units: 0, orders: 0 }), e = (out.byEntity[d.entity || NO_ENTITY] ??= { units: 0, orders: 0 });
    out.units += d.qty; c.units += d.qty; e.units += d.qty;
    const k = entryOf(d.id);
    if (!seen.has(k)) { seen.add(k); out.orders += d.orders; c.orders += d.orders; e.orders += d.orders; }
  }
  return out;
}

/** Today, this week (from Monday), month to date and to date. `today` is the India date, yyyy-MM-dd. */
export function dispatchPeriods(dispatches: DailyDispatch[], today: string): Period[] {
  const ds = live(dispatches).filter((d) => d.date <= today);
  const first = ds.reduce((m, d) => (d.date < m ? d.date : m), today);
  const spans: [Period['key'], string, string][] = [['today', 'Today', today], ['week', 'This week', weekStart(today)], ['month', 'Month to date', monthStart(today)], ['all', 'To date', first]];
  return spans.map(([key, label, from]) => ({ key, label, from, ...tally(ds.filter((d) => d.date >= from)) }));
}

export type ProductRange = 'month' | '30d' | 'all';
export const PRODUCT_RANGES: Record<ProductRange, string> = { month: 'This month', '30d': 'Last 30 days', all: 'All time' };
export const rangeStart = (range: ProductRange, today: string) => (range === 'month' ? monthStart(today) : range === '30d' ? addDays(today, -29) : '');

export interface ProductSold { code: string; name: string; byChannel: Record<string, number>; units: number; last: string }
/** Units sold per product (by channel), with the last day it went out. Most units first. */
export function productsSold(dispatches: DailyDispatch[], range: ProductRange, today: string): ProductSold[] {
  const from = rangeStart(range, today);
  const m = new Map<string, ProductSold>();
  for (const d of live(dispatches)) {
    if (d.date < from || d.date > today) continue;
    const p = m.get(d.code) ?? { code: d.code, name: d.name, byChannel: {}, units: 0, last: '' };
    p.byChannel[d.channel] = (p.byChannel[d.channel] ?? 0) + d.qty;
    p.units += d.qty;
    if (d.date > p.last) p.last = d.date;
    if (!p.name && d.name) p.name = d.name;
    m.set(d.code, p);
  }
  return [...m.values()].sort((a, b) => b.units - a.units || a.code.localeCompare(b.code));
}

export interface TrendDay { date: string; units: number; byChannel: Record<string, number> }
/** Every one of the last `days` days up to today (oldest first), days with nothing included as 0. */
export function dispatchTrend(dispatches: DailyDispatch[], today: string, days = 30): TrendDay[] {
  const out: TrendDay[] = Array.from({ length: days }, (_, i) => ({ date: addDays(today, i - days + 1), units: 0, byChannel: {} }));
  const at = new Map(out.map((t) => [t.date, t]));
  for (const d of live(dispatches)) {
    const t = at.get(d.date);
    if (!t) continue;
    t.units += d.qty; t.byChannel[d.channel] = (t.byChannel[d.channel] ?? 0) + d.qty;
  }
  return out;
}

/* ---------------- Delivery status of pulled orders ---------------- */

export const DELIVERY = ['DELIVERED', 'OUT_FOR_DELIVERY', 'IN_TRANSIT', 'PICKUP_PENDING', 'EXCEPTION', 'RTO', 'CANCELLED', 'UNKNOWN'] as const;
export type Delivery = (typeof DELIVERY)[number];
export const DELIVERY_LABEL: Record<Delivery, string> = {
  DELIVERED: 'Delivered', OUT_FOR_DELIVERY: 'Out for delivery', IN_TRANSIT: 'In transit', PICKUP_PENDING: 'Pickup pending',
  EXCEPTION: 'Delivery problem', RTO: 'Returning (RTO)', CANCELLED: 'Cancelled', UNKNOWN: 'No status',
};
/** Still on its way to the customer: these are the ones to chase when they take too long. */
export const OPEN: Delivery[] = ['OUT_FOR_DELIVERY', 'IN_TRANSIT', 'PICKUP_PENDING', 'EXCEPTION', 'UNKNOWN'];

/** Shiprocket's courier status in one of a few plain groups. The order of the checks matters: "RTO DELIVERED" is a return, "UNDELIVERED" is not delivered. */
export function deliveryOf(status: string): Delivery {
  const s = status.trim().toUpperCase();
  if (!s) return 'UNKNOWN';
  if (/\bRTO\b|RETURN/.test(s)) return 'RTO';
  if (/CANCEL/.test(s)) return 'CANCELLED';
  if (/UNDELIVERED|LOST|DAMAGED|DESTROYED|NDR|DISPOSED/.test(s)) return 'EXCEPTION';
  if (/OUT FOR DELIVERY/.test(s)) return 'OUT_FOR_DELIVERY';
  if (/DELIVERED/.test(s)) return 'DELIVERED';
  if (/PICKED ?UP|SHIPPED|IN ?TRANSIT|REACHED|DELAYED|MISROUTED|DESTINATION|HUB/.test(s)) return 'IN_TRANSIT';
  if (/PICKUP|^NEW$|INVOICED|READY TO SHIP|MANIFEST|AWB ASSIGNED|LABEL/.test(s)) return 'PICKUP_PENDING';
  return 'IN_TRANSIT';
}

export interface OrderStatus { key: string; orderNo: string; channel: string; shippedOn: string; status: string; delivery: Delivery; awb: string; units: number; products: string; confirmed: boolean }
/** The pulled orders, one row per order (its product lines added up). Orders left out by the team are not counted. */
export function orderStatuses(drafts: Draft[]): OrderStatus[] {
  const m = new Map<string, OrderStatus>();
  for (const d of drafts) {
    if (d.status === 'SKIPPED') continue;
    const key = `${d.source}|${d.orderId}`;
    const o = m.get(key) ?? { key, orderNo: d.orderNo || d.orderId, channel: d.channel, shippedOn: d.shippedOn, status: d.statusSrc, delivery: deliveryOf(d.statusSrc), awb: d.awb, units: 0, products: '', confirmed: d.status === 'CONFIRMED' };
    o.units += d.qty;
    const name = d.product || d.sku;
    if (name && !o.products.split(' · ').includes(name)) o.products = o.products ? `${o.products} · ${name}` : name;
    if (!o.awb && d.awb) o.awb = d.awb;
    m.set(key, o);
  }
  return [...m.values()].sort((a, b) => (a.shippedOn < b.shippedOn ? 1 : a.shippedOn > b.shippedOn ? -1 : a.orderNo.localeCompare(b.orderNo)));
}

export interface DeliverySummary { total: number; counts: Record<Delivery, number>; late: (OrderStatus & { age: number })[] }
/** How many pulled orders are in each group, and the ones still open `lateAfter` or more days after they left (oldest first). */
export function deliverySummary(orders: OrderStatus[], today: string, lateAfter = 5): DeliverySummary {
  const counts = Object.fromEntries(DELIVERY.map((k) => [k, 0])) as Record<Delivery, number>;
  for (const o of orders) counts[o.delivery]++;
  const late = orders
    .filter((o) => OPEN.includes(o.delivery) && isDay(o.shippedOn))
    .map((o) => ({ ...o, age: daysBetween(o.shippedOn, today) }))
    .filter((o) => o.age >= lateAfter)
    .sort((a, b) => b.age - a.age || a.orderNo.localeCompare(b.orderNo));
  return { total: orders.length, counts, late };
}
