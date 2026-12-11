/**
 * The shared warehouse pool of Jins, Nibit and Brandex: one stock list, split by platform.
 *
 * Everything is kept in one Google Sheet (see poolSheet.ts) and worked out here from its rows, never stored as a
 * running number:
 *   on hand      = sum of the Ledger
 *   allocated    = sum of the Allocations for a platform
 *   blocked      = quantities of that platform's PLANNED shipments (booked, not yet out of the warehouse)
 *   free to plan = allocated - blocked
 *   unallocated  = on hand - everything allocated
 * A dispatch takes the stock out of the Ledger and out of the platform's allocation in the same step.
 * No network and no database here, so it can be tested on its own.
 */
import { readDrafts, type Draft } from '@/lib/wms/orderSync';
import { orderStatuses, type OrderStatus } from '@/lib/wms/dispatchStats';

export const TABS = {
  Items: ['item_code', 'fsn', 'description', 'brand', 'uom', 'reorder_level', 'active'],
  Ledger: ['move_id', 'date', 'item_code', 'type', 'sellable', 'unsellable', 'platform', 'ref_type', 'ref_no', 'note', 'by', 'at'],
  Allocations: ['alloc_id', 'date', 'item_code', 'platform', 'qty', 'note', 'by', 'at'],
  Shipments: ['shipment_no', 'status', 'platform', 'entity', 'po_number', 'invoice_no', 'invoice_date', 'eway_bill', 'appointment_id', 'appointment_date', 'appointment_time', 'ship_from', 'ship_to', 'transporter', 'vehicle_no', 'planned_on', 'dispatched_on', 'delivered_on', 'grn_no', 'plan_file', 'invoice_file', 'eway_file', 'grn_file', 'notes', 'created_by', 'created_at', 'updated_by', 'updated_at'],
  Shipment_Lines: ['shipment_no', 'item_code', 'qty_planned', 'qty_dispatched', 'qty_received', 'note'],
  Inwards: ['inward_no', 'status', 'supplier', 'invoice_no', 'invoice_date', 'eway_bill', 'transporter', 'tracking_no', 'expected_on', 'received_on', 'grn_no', 'notes', 'by', 'at', 'invoice_file', 'created_by'],
  Inward_Lines: ['inward_no', 'item_code', 'qty_invoiced', 'boxes', 'qty_received', 'qty_unsellable'],
  Platforms: ['platform', 'active'],
  Entities: ['entity', 'legal_name', 'gstin'],
  Dispatches: ['dispatch_id', 'date', 'channel', 'platform', 'entity', 'item_code', 'qty', 'orders', 'note', 'by', 'at', 'reversed_by', 'reversed_at'],
  Order_Drafts: ['draft_id', 'source', 'channel', 'order_id', 'order_no', 'awb', 'status_src', 'shipped_on', 'sku', 'product', 'qty', 'status', 'dispatch_no', 'pulled_at', 'by', 'at', 'pickup'],
  Sku_Map: ['sku', 'item_code', 'qty_per', 'by', 'at'],
} as const;
/** Added after the first sheets were made: a sheet without them is still read (as empty), and gets them on its next save. */
export const OPTIONAL_TABS: string[] = ['Dispatches', 'Order_Drafts', 'Sku_Map'];
export const OPTIONAL_COLUMNS: Record<string, string[]> = { Inwards: ['invoice_file', 'created_by'], Dispatches: ['reversed_by', 'reversed_at'], Order_Drafts: ['pickup'] };

/**
 * Daily dispatches that are not shipment plans: single orders going out every day. Each channel uses up the stock of
 * one platform, so the platform's contact sees it come off their allocation.
 */
export const CHANNELS: Record<string, string> = { 'Easy Ship': 'Amazon', Website: 'D2C & CRED', CRED: 'D2C & CRED' };
export type TabName = keyof typeof TABS;
export type Row = Record<string, string | number>;
export type Book = Record<TabName, Row[]>;

export const SHIPMENT_STATUS = ['PLANNED', 'DISPATCHED', 'DELIVERED', 'CANCELLED'] as const;
export const STATUS_LABEL: Record<string, string> = { PLANNED: 'Planned · stock blocked', DISPATCHED: 'On the way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', EXPECTED: 'On the way to the warehouse', RECEIVED: 'Received into stock' };

const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => String(v ?? '').trim();
const yes = (v: unknown) => !/^(no|false|0)$/i.test(str(v));

/** Sheet rows (first row = column names) as objects. Columns the sheet has in another order, or extra ones, are fine. */
export function toRows(values: unknown[][] | undefined): Row[] {
  if (!values?.length) return [];
  const head = values[0].map(str);
  return values.slice(1).filter((r) => r.some((c) => str(c) !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h, typeof r[i] === 'number' ? (r[i] as number) : str(r[i])])));
}
/** One object as a sheet row, in the tab's column order. */
export const toCells = (tab: TabName, row: Row): (string | number)[] => TABS[tab].map((c) => row[c] ?? '');

export interface PlatformStock { allocated: number; blocked: number; free: number }
export interface ItemStock {
  code: string; fsn: string; name: string; brand: string; reorder: number;
  onHand: number; unsellable: number; expected: number; allocated: number; unallocated: number; blocked: number;
  platforms: Record<string, PlatformStock>;
}
export interface ShipmentLine { code: string; name: string; planned: number; dispatched: number; received: number | null; note: string }
export interface Shipment {
  no: string; status: string; platform: string; entity: string; po: string; invoiceNo: string; invoiceDate: string; ewayBill: string;
  appointmentId: string; appointmentDate: string; appointmentTime: string; shipFrom: string; shipTo: string; transporter: string; vehicle: string;
  plannedOn: string; dispatchedOn: string; deliveredOn: string; grnNo: string;
  files: { plan: string; invoice: string; eway: string; grn: string };
  notes: string; createdBy: string; createdAt: string; lines: ShipmentLine[]; units: number;
}
export interface Inward { no: string; status: string; supplier: string; invoiceNo: string; invoiceDate: string; ewayBill: string; transporter: string; tracking: string; expectedOn: string; receivedOn: string; grnNo: string; notes: string; file: string; createdBy: string; lines: { code: string; name: string; invoiced: number; received: number; unsellable: number }[] }
export interface DailyDispatch { id: string; date: string; channel: string; platform: string; entity: string; code: string; name: string; qty: number; orders: number; note: string; by: string; reversed: boolean }
export interface Pool { platforms: string[]; entities: string[]; items: ItemStock[]; shipments: Shipment[]; inwards: Inward[]; dispatches: DailyDispatch[]; drafts: Draft[]; skuMap: { sku: string; code: string; per: number }[]; /** every pulled order (waiting or confirmed) with its courier status */ orders: OrderStatus[] }

export const platformsOf = (book: Book) => book.Platforms.filter((p) => str(p.platform) && yes(p.active)).map((p) => str(p.platform));

/** Everything the screens show, worked out from the sheet. */
export function buildPool(book: Book): Pool {
  const platforms = platformsOf(book);
  const names = new Map(book.Items.map((i) => [str(i.item_code), str(i.description)]));
  const status = new Map(book.Shipments.map((s) => [str(s.shipment_no), str(s.status)]));
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const onHand = new Map<string, number>(), bad = new Map<string, number>(), alloc = new Map<string, number>(), blocked = new Map<string, number>(), expected = new Map<string, number>();
  for (const m of book.Ledger) { add(onHand, str(m.item_code), num(m.sellable)); add(bad, str(m.item_code), num(m.unsellable)); }
  for (const a of book.Allocations) add(alloc, `${str(a.item_code)}|${str(a.platform)}`, num(a.qty));
  const platformOf = new Map(book.Shipments.map((s) => [str(s.shipment_no), str(s.platform)]));
  for (const l of book.Shipment_Lines) if (status.get(str(l.shipment_no)) === 'PLANNED') add(blocked, `${str(l.item_code)}|${platformOf.get(str(l.shipment_no))}`, num(l.qty_planned));
  const inStatus = new Map(book.Inwards.map((s) => [str(s.inward_no), str(s.status)]));
  for (const l of book.Inward_Lines) if (inStatus.get(str(l.inward_no)) === 'EXPECTED') add(expected, str(l.item_code), num(l.qty_invoiced));

  // a platform that was switched off but still holds stock stays visible
  const all = [...new Set([...platforms, ...book.Allocations.map((a) => str(a.platform)), ...book.Shipments.filter((s) => str(s.status) === 'PLANNED').map((s) => str(s.platform))])].filter(Boolean);
  const items = book.Items.filter((i) => str(i.item_code) && yes(i.active)).map((i): ItemStock => {
    const code = str(i.item_code);
    const per: Record<string, PlatformStock> = {};
    let allocated = 0, blockedAll = 0;
    for (const p of all) {
      const a = alloc.get(`${code}|${p}`) ?? 0, b = blocked.get(`${code}|${p}`) ?? 0;
      if (a || b || platforms.includes(p)) per[p] = { allocated: a, blocked: b, free: a - b };
      allocated += a; blockedAll += b;
    }
    const have = onHand.get(code) ?? 0;
    return { code, fsn: str(i.fsn), name: str(i.description), brand: str(i.brand), reorder: num(i.reorder_level), onHand: have, unsellable: bad.get(code) ?? 0, expected: expected.get(code) ?? 0, allocated, unallocated: have - allocated, blocked: blockedAll, platforms: per };
  });

  const linesOf = new Map<string, ShipmentLine[]>();
  for (const l of book.Shipment_Lines) {
    const k = str(l.shipment_no); if (!linesOf.has(k)) linesOf.set(k, []);
    linesOf.get(k)!.push({ code: str(l.item_code), name: names.get(str(l.item_code)) ?? '', planned: num(l.qty_planned), dispatched: num(l.qty_dispatched), received: str(l.qty_received) === '' ? null : num(l.qty_received), note: str(l.note) });
  }
  const shipments = book.Shipments.filter((s) => str(s.shipment_no)).map((s): Shipment => {
    const lines = linesOf.get(str(s.shipment_no)) ?? [];
    return {
      no: str(s.shipment_no), status: str(s.status), platform: str(s.platform), entity: str(s.entity), po: str(s.po_number), invoiceNo: str(s.invoice_no), invoiceDate: str(s.invoice_date), ewayBill: str(s.eway_bill),
      appointmentId: str(s.appointment_id), appointmentDate: str(s.appointment_date), appointmentTime: str(s.appointment_time), shipFrom: str(s.ship_from), shipTo: str(s.ship_to), transporter: str(s.transporter), vehicle: str(s.vehicle_no),
      plannedOn: str(s.planned_on), dispatchedOn: str(s.dispatched_on), deliveredOn: str(s.delivered_on), grnNo: str(s.grn_no),
      files: { plan: str(s.plan_file), invoice: str(s.invoice_file), eway: str(s.eway_file), grn: str(s.grn_file) },
      notes: str(s.notes), createdBy: str(s.created_by), createdAt: str(s.created_at), lines, units: lines.reduce((t, l) => t + l.planned, 0),
    };
  }).reverse();

  const inLines = new Map<string, Inward['lines']>();
  for (const l of book.Inward_Lines) {
    const k = str(l.inward_no); if (!inLines.has(k)) inLines.set(k, []);
    inLines.get(k)!.push({ code: str(l.item_code), name: names.get(str(l.item_code)) ?? '', invoiced: num(l.qty_invoiced), received: num(l.qty_received), unsellable: num(l.qty_unsellable) });
  }
  const inwards = book.Inwards.filter((s) => str(s.inward_no)).map((s): Inward => ({ no: str(s.inward_no), status: str(s.status), supplier: str(s.supplier), invoiceNo: str(s.invoice_no), invoiceDate: str(s.invoice_date), ewayBill: str(s.eway_bill), transporter: str(s.transporter), tracking: str(s.tracking_no), expectedOn: str(s.expected_on), receivedOn: str(s.received_on), grnNo: str(s.grn_no), notes: str(s.notes), file: str(s.invoice_file), createdBy: str(s.created_by), lines: inLines.get(str(s.inward_no)) ?? [] })).reverse();
  const dispatches = (book.Dispatches ?? []).filter((d) => str(d.dispatch_id)).map((d): DailyDispatch => ({ id: str(d.dispatch_id), date: str(d.date), channel: str(d.channel), platform: str(d.platform), entity: str(d.entity), code: str(d.item_code), name: names.get(str(d.item_code)) ?? '', qty: num(d.qty), orders: num(d.orders), note: str(d.note), by: str(d.by), reversed: !!str(d.reversed_at) })).reverse();
  const allDrafts = readDrafts(book.Order_Drafts ?? []);
  const drafts = allDrafts.filter((d) => d.status === 'DRAFT');
  const skuMap = (book.Sku_Map ?? []).filter((r) => str(r.sku) && str(r.item_code)).map((r) => ({ sku: str(r.sku), code: str(r.item_code), per: Math.max(1, num(r.qty_per) || 1) }));

  return { platforms, entities: book.Entities.map((e) => str(e.entity)).filter(Boolean), items, shipments, inwards, dispatches, drafts, skuMap, orders: orderStatuses(allDrafts) };
}

/** What a client POC may see: only their platforms, and of the stock only what is set aside for those. */
export function forPlatforms(pool: Pool, mine: string[]): Pool {
  const allowed = mine.length ? pool.platforms.filter((p) => mine.includes(p)) : pool.platforms;
  const items = pool.items.map((i) => {
    const platforms = Object.fromEntries(Object.entries(i.platforms).filter(([p]) => allowed.includes(p)));
    const allocated = Object.values(platforms).reduce((t, p) => t + p.allocated, 0), blocked = Object.values(platforms).reduce((t, p) => t + p.blocked, 0);
    return { ...i, platforms, allocated, blocked, onHand: 0, unsellable: 0, unallocated: 0, expected: i.expected };
  }).filter((i) => i.allocated !== 0 || i.blocked !== 0);
  return { platforms: allowed, entities: pool.entities, items, shipments: pool.shipments.filter((s) => allowed.includes(s.platform)), inwards: pool.inwards, dispatches: pool.dispatches.filter((d) => allowed.includes(d.platform) && !d.reversed), drafts: [], skuMap: [], orders: [] };
}

export interface LineIn { code: string; qty: number }
const cleanLines = (lines: LineIn[]) => {
  const m = new Map<string, number>();
  for (const l of lines) { const q = Math.floor(num(l.qty)); if (str(l.code) && q > 0) m.set(str(l.code), (m.get(str(l.code)) ?? 0) + q); }
  return [...m].map(([code, qty]) => ({ code, qty }));
};

/** Why a booking cannot go through, or null. A booking may only take what its platform has free. */
export function bookingProblem(pool: Pool, platform: string, lines: LineIn[]): string | null {
  if (!pool.platforms.includes(platform)) return 'Choose a platform.';
  const wanted = cleanLines(lines);
  if (!wanted.length) return 'Add at least one product with a quantity.';
  const byCode = new Map(pool.items.map((i) => [i.code, i]));
  for (const l of wanted) {
    const item = byCode.get(l.code);
    if (!item) return `${l.code} is not in the item list.`;
    const free = item.platforms[platform]?.free ?? 0;
    if (l.qty > free) return `${item.name || l.code}: ${l.qty} asked for, but only ${Math.max(free, 0)} is free for ${platform}. Ask Backbone to allocate more.`;
  }
  return null;
}
export const bookingLines = cleanLines;

/** Why a day's dispatch cannot be recorded, or null. It takes stock on hand that is free for the channel's platform. */
export function dailyProblem(pool: Pool, channel: string, lines: LineIn[]): string | null {
  const platform = CHANNELS[channel];
  if (!platform) return 'Choose Easy Ship, Website or CRED.';
  if (!pool.platforms.includes(platform)) return `The platform "${platform}" is not in the warehouse's platform list.`;
  const wanted = cleanLines(lines);
  if (!wanted.length) return 'Add at least one product with a quantity.';
  const byCode = new Map(pool.items.map((i) => [i.code, i]));
  for (const l of wanted) {
    const item = byCode.get(l.code);
    if (!item) return `${l.code} is not in the item list.`;
    if (l.qty > item.onHand) return `${item.name || l.code}: ${l.qty} entered, but only ${Math.max(item.onHand, 0)} is in the warehouse.`;
    const free = item.platforms[platform]?.free ?? 0;
    if (l.qty > free) return `${item.name || l.code}: ${l.qty} entered, but only ${Math.max(free, 0)} is free for ${platform}. Allocate more to ${platform} first.`;
  }
  return null;
}

/** Why a shipment to the warehouse cannot be created, or null. */
export function inwardProblem(pool: Pool, lines: LineIn[]): string | null {
  const wanted = cleanLines(lines);
  if (!wanted.length) return 'Add at least one product with a quantity.';
  const known = new Set(pool.items.map((i) => i.code));
  const missing = wanted.find((l) => !known.has(l.code));
  return missing ? `${missing.code} is not in the item list. Ask Backbone to add the product first.` : null;
}

export interface DayRow { date: string; channels: Record<string, { units: number; orders: number }>; units: number }
/** The tracker: one row per day (newest first), units and orders per channel. Orders are counted once per entry, not per product line. */
export function dailySummary(dispatches: DailyDispatch[]): DayRow[] {
  const days = new Map<string, DayRow>(), seen = new Set<string>();
  for (const d of dispatches) {
    if (d.reversed) continue;
    if (!days.has(d.date)) days.set(d.date, { date: d.date, channels: {}, units: 0 });
    const row = days.get(d.date)!, c = (row.channels[d.channel] ??= { units: 0, orders: 0 });
    c.units += d.qty; row.units += d.qty;
    const entry = d.id.split('/')[0];
    if (!seen.has(entry)) { seen.add(entry); c.orders += d.orders; }
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Why an allocation change cannot go through, or null. qty is a change: + allocate, - release. */
export function allocationProblem(pool: Pool, code: string, platform: string, qty: number): string | null {
  const item = pool.items.find((i) => i.code === code);
  if (!item) return 'That product is not in the item list.';
  if (!pool.platforms.includes(platform)) return 'Choose a platform.';
  if (!Number.isInteger(qty) || qty === 0) return 'Enter a whole number of units.';
  const now = item.platforms[platform] ?? { allocated: 0, blocked: 0, free: 0 };
  if (qty > 0 && qty > item.unallocated) return `Only ${Math.max(item.unallocated, 0)} of this product is unallocated.`;
  if (qty < 0 && -qty > now.free) return `Only ${Math.max(now.free, 0)} can be released: the rest is blocked in shipment plans.`;
  return null;
}

/** The next document number of the month: SHP-2612-0007. */
export function nextNo(prefix: 'SHP' | 'IN' | 'DD', existing: string[], now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const stem = `${prefix}-${String(ist.getUTCFullYear()).slice(2)}${String(ist.getUTCMonth() + 1).padStart(2, '0')}-`;
  const max = existing.filter((n) => n.startsWith(stem)).reduce((m, n) => Math.max(m, Number(n.slice(stem.length)) || 0), 0);
  return `${stem}${String(max + 1).padStart(4, '0')}`;
}
export const nextId = (prefix: 'M' | 'A', existing: string[], offset = 0) =>
  `${prefix}${String(existing.reduce((m, n) => Math.max(m, Number(String(n).slice(1)) || 0), 0) + 1 + offset).padStart(5, '0')}`;

/** A stored file: "<drive id>|<file name>". */
export const fileRef = (id: string, name: string) => `${id}|${name.replace(/\|/g, ' ')}`;
export const parseFile = (ref: string) => { const i = ref.indexOf('|'); return ref ? { id: i < 0 ? ref : ref.slice(0, i), name: i < 0 ? 'File' : ref.slice(i + 1) } : null; };
