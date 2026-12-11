/**
 * Orders shipped through Shiprocket (Website) and EasyEcom (CRED), pulled into the warehouse as drafts.
 *
 *   pull     -> one draft row per order and product (no customer name, phone or address is kept)
 *   match    -> each marketplace SKU points to one or more warehouse item codes (a combo takes several), remembered
 *   confirm  -> the Warehouse/Operations team confirms one day of one channel: it becomes one Daily dispatch entry,
 *               which takes the stock off, exactly as a typed entry does
 * An order already pulled is never pulled again, so a day is never counted twice. No network here.
 */
import type { Row } from '@/lib/wms/pool';

export interface OrderLine { source: 'SHIPROCKET' | 'EASYECOM'; channel: string; orderId: string; orderNo: string; awb: string; statusSrc: string; shippedOn: string; sku: string; product: string; qty: number; pickup?: string }
export interface Draft extends OrderLine { id: string; status: 'DRAFT' | 'CONFIRMED' | 'SKIPPED'; dispatchNo: string }
export type SkuMap = Map<string, { code: string; per: number }[]>;

const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };
export const skuKey = (sku: string) => sku.trim().toUpperCase();

/** Shiprocket statuses that mean the parcel has left the warehouse. */
const LEFT = /PICKED ?UP|SHIPPED|IN ?TRANSIT|OUT FOR DELIVERY|DELIVERED|REACHED|RTO|UNDELIVERED|DELAYED|LOST|DAMAGED|MISROUTED|DESTROYED/i;
const NOT_YET = /^(NEW|INVOICED|READY TO SHIP|PICKUP (SCHEDULED|QUEUED|ERROR|RESCHEDULED|EXCEPTION)|OUT FOR PICKUP|CANCEL+ED|CANCELLATION REQUESTED|PICKUP GENERATED)$/i;

/** A date as yyyy-MM-dd, from "2026-12-09 14:02:11", "09 Dec 2026, 02:11 PM", an ISO time, etc. Empty if unreadable. */
export function dayOf(v: unknown): string {
  const t = s(v);
  if (!t) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const d = new Date(t.replace(/,/g, ''));
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
}

/**
 * Shiprocket's order list (GET /v1/external/orders) as order lines. Reads defensively: the list may sit at data or
 * data.data, and product and shipment fields go by a few names. Only parcels that have left the warehouse are kept,
 * dated by their pickup (or ship) date.
 */
export function parseShiprocketOrders(json: unknown): OrderLine[] {
  const root = json as { data?: unknown };
  const list = (Array.isArray(root?.data) ? root.data : Array.isArray((root?.data as { data?: unknown })?.data) ? (root.data as { data: unknown[] }).data : []) as Record<string, unknown>[];
  const out: OrderLine[] = [];
  for (const o of list) {
    const status = s(o.status);
    const ships = (Array.isArray(o.shipments) ? o.shipments : o.shipments ? [o.shipments] : []) as Record<string, unknown>[];
    const sh = ships[0] ?? {};
    const picked = dayOf(sh.pickedup_timestamp ?? sh.pickup_date ?? sh.shipped_date ?? o.pickedup_timestamp ?? o.shipped_date);
    if (NOT_YET.test(status) || !(LEFT.test(status) || picked)) continue;
    const day = picked || dayOf(o.updated_at) || dayOf(o.created_at);
    if (!day) continue;
    const products = (Array.isArray(o.products) ? o.products : []) as Record<string, unknown>[];
    for (const p of products) {
      const sku = s(p.channel_sku ?? p.sku ?? p.product_sku);
      const qty = n(p.quantity ?? p.units ?? p.qty);
      if (!sku || qty <= 0) continue;
      out.push({ pickup: s(o.pickup_location), source: 'SHIPROCKET', channel: 'Website', orderId: s(o.id), orderNo: s(o.channel_order_id ?? o.order_id ?? o.id), awb: s(sh.awb ?? sh.awb_code ?? o.awb_code), statusSrc: status, shippedOn: day, sku, product: s(p.name ?? p.product_name).slice(0, 120), qty: Math.round(qty) });
    }
  }
  return out;
}

export interface OrderState { source: OrderLine['source']; orderId: string; statusSrc: string; awb: string; pickup?: string }
/**
 * The current status of every order on a page of Shiprocket's list, shipped or not (a parcel cancelled or sent back
 * after it was pulled must show it). Only the status and AWB: nothing about the customer.
 */
export function parseShiprocketStatuses(json: unknown): OrderState[] {
  const root = json as { data?: unknown };
  const list = (Array.isArray(root?.data) ? root.data : Array.isArray((root?.data as { data?: unknown })?.data) ? (root.data as { data: unknown[] }).data : []) as Record<string, unknown>[];
  return list.filter((o) => s(o.id)).map((o) => {
    const ships = (Array.isArray(o.shipments) ? o.shipments : o.shipments ? [o.shipments] : []) as Record<string, unknown>[];
    const sh = ships[0] ?? {};
    return { source: 'SHIPROCKET', orderId: s(o.id), statusSrc: s(o.status), awb: s(sh.awb ?? sh.awb_code ?? o.awb_code), pickup: s(o.pickup_location) };
  });
}

/** Which pulled drafts have a newer courier status (or an AWB they lacked): draft id -> the new values. */
export function statusChanges(drafts: Pick<Draft, 'id' | 'source' | 'orderId' | 'statusSrc' | 'awb'>[], states: OrderState[]): Map<string, { statusSrc: string; awb: string }> {
  const now = new Map(states.filter((x) => x.statusSrc).map((x) => [`${x.source}|${x.orderId}`, x]));
  const out = new Map<string, { statusSrc: string; awb: string }>();
  for (const d of drafts) {
    const x = now.get(`${d.source}|${d.orderId}`);
    if (!x) continue;
    const awb = d.awb || x.awb;
    if (x.statusSrc !== d.statusSrc || awb !== d.awb) out.set(d.id, { statusSrc: x.statusSrc, awb });
  }
  return out;
}

const keyOf = (l: Pick<OrderLine, 'source' | 'orderId' | 'sku'>) => `${l.source}|${l.orderId}|${skuKey(l.sku)}`;

/** The pulled lines not yet in the drafts (by source, order and SKU). Lines of the same order and SKU are added up. */
export function newLines(existing: Pick<OrderLine, 'source' | 'orderId' | 'sku'>[], pulled: OrderLine[]): OrderLine[] {
  const had = new Set(existing.map(keyOf));
  const merged = new Map<string, OrderLine>();
  for (const l of pulled) {
    const k = keyOf(l);
    if (had.has(k)) continue;
    const m = merged.get(k);
    if (m) m.qty += l.qty; else merged.set(k, { ...l });
  }
  return [...merged.values()];
}

/** The SKU list from the sheet: one row per SKU and item (a combo has several rows). */
export function readSkuMap(rows: Row[]): SkuMap {
  const map: SkuMap = new Map();
  for (const r of rows) {
    const k = skuKey(s(r.sku)), code = s(r.item_code), per = Math.max(1, Math.round(n(r.qty_per) || 1));
    if (!k || !code) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push({ code, per });
  }
  return map;
}

/** The warehouse items a SKU takes: the remembered match, else the item whose code is the SKU itself. */
export function itemsFor(sku: string, map: SkuMap, codes: Set<string>): { code: string; per: number }[] | null {
  const m = map.get(skuKey(sku));
  if (m?.length) return m;
  const direct = [...codes].find((c) => skuKey(c) === skuKey(sku));
  return direct ? [{ code: direct, per: 1 }] : null;
}

export interface DayPlan { date: string; channel: string; orders: number; lines: { code: string; qty: number }[]; unmatched: string[]; draftIds: string[] }
/** One day of one channel's drafts as a Daily dispatch: units per warehouse item, orders counted once, SKUs not matched listed. */
export function planDay(drafts: Draft[], date: string, channel: string, map: SkuMap, codes: Set<string>): DayPlan {
  const mine = drafts.filter((d) => d.status === 'DRAFT' && d.shippedOn === date && d.channel === channel);
  const units = new Map<string, number>(), unmatched = new Set<string>();
  for (const d of mine) {
    const items = itemsFor(d.sku, map, codes);
    if (!items) { unmatched.add(d.sku); continue; }
    for (const i of items) units.set(i.code, (units.get(i.code) ?? 0) + d.qty * i.per);
  }
  return { date, channel, orders: new Set(mine.map((d) => `${d.source}|${d.orderId}`)).size, lines: [...units].map(([code, qty]) => ({ code, qty })), unmatched: [...unmatched], draftIds: mine.map((d) => d.id) };
}

export function readDrafts(rows: Row[]): Draft[] {
  return rows.filter((r) => s(r.draft_id)).map((r) => ({
    id: s(r.draft_id), source: (s(r.source) === 'EASYECOM' ? 'EASYECOM' : 'SHIPROCKET'), channel: s(r.channel), orderId: s(r.order_id), orderNo: s(r.order_no), awb: s(r.awb),
    statusSrc: s(r.status_src), shippedOn: s(r.shipped_on), sku: s(r.sku), product: s(r.product), qty: n(r.qty), pickup: s(r.pickup),
    status: (s(r.status) === 'CONFIRMED' ? 'CONFIRMED' : s(r.status) === 'SKIPPED' ? 'SKIPPED' : 'DRAFT'), dispatchNo: s(r.dispatch_no),
  }));
}

/** Is this pickup location one of ours? No choice made yet (empty list) = every location counts. Names compared without case. */
export const isOurPickup = (pickup: string | undefined, ours: string[]) => !ours.length || !pickup || ours.some((o) => o.trim().toLowerCase() === pickup.trim().toLowerCase());

/** Drafts still waiting whose order turned out to come from another pickup location: draft id -> that location. */
export function otherPickupDrafts(drafts: Pick<Draft, 'id' | 'source' | 'orderId' | 'status' | 'pickup'>[], states: OrderState[], ours: string[]): Map<string, string> {
  const where = new Map(states.filter((x) => x.pickup).map((x) => [`${x.source}|${x.orderId}`, x.pickup!]));
  const out = new Map<string, string>();
  if (!ours.length) return out;
  for (const d of drafts) {
    if (d.status !== 'DRAFT') continue;
    const p = d.pickup || where.get(`${d.source}|${d.orderId}`);
    if (p && !isOurPickup(p, ours)) out.set(d.id, p);
  }
  return out;
}

/** The warehouse's opening stock (Dec 2026 report) already counted Website orders shipped up to 9 Dec; earlier orders are never pulled. */
export const PULL_FROM = '2026-12-10';
export const afterOpening = (l: Pick<OrderLine, 'shippedOn'>) => l.shippedOn >= PULL_FROM;
