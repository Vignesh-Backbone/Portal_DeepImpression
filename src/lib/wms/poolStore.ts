/** The actions on the warehouse pool: each reads the sheet fresh, checks the rule, then writes. One at a time. */
import { OLD_D2C, lastUndo, undoProblem, allocationProblem, bookingLines, bookingProblem, buildPool, channelPlatform, dailyProblem, damageProblem, fileRef, inspectProblem, inwardProblem, moveProblem, nextId, nextNo, returnProblem, type Book, type LineIn, type Outcome, type Pool, type Row } from '@/lib/wms/pool';
import { GENERAL, badLocation, newItem, type Bin, type ItemInput } from '@/lib/wms/locations';
import { PoolError, appendRows, commit, discard, readBook, saveDocument, updateRows } from '@/lib/wms/poolSheet';
import { istDayKey } from '@/lib/recurringSchedule';
import { afterOpening, isOurPickup, otherPickupDrafts, newLines, planDay, readDrafts, readSkuMap, skuKey, statusChanges, type OrderLine, type OrderState } from '@/lib/wms/orderSync';

let queue: Promise<unknown> = Promise.resolve();
/** Two saves at the same moment would both see the same free stock, so they take turns (within one server); each ends with one upload of the sheet. */
const inTurn = <T,>(work: () => Promise<T>): Promise<T> => { const run = async () => { actionAt = new Date().toISOString(); try { const r = await work(); await commit(); return r; } finally { discard(); actionAt = null; } }; const next = queue.then(run, run); queue = next.catch(() => undefined); return next; };

/** One time for every row an action writes, so the Ledger and Allocations rows of an action match its Movements rows exactly. */
let actionAt: string | null = null;
const stamp = () => actionAt ?? new Date().toISOString();
const today = () => istDayKey(new Date());
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
async function fresh(): Promise<{ book: Book; pool: Pool }> {
  const book = await readBook(true);
  if (!book) throw new PoolError('The warehouse database has not been set up yet.');
  return { book, pool: buildPool(book) };
}

interface Move { date: string; code: string; type: string; qty: number; from: string; to: string; ref: string; note?: string }
/** Writes the Movements rows of an action (the report register): one per product and step, from one location to another. */
async function logMoves(book: Book, by: string, moves: Move[]) {
  book.Movements ??= [];
  const ids = book.Movements.map((r) => String(r.move_no));
  await appendRows('Movements', moves.filter((m) => m.qty > 0).map((m, i): Row => ({ move_no: nextId('V', ids, i), date: m.date, item_code: m.code, type: m.type, qty: m.qty, from_loc: m.from, to_loc: m.to, ref_no: m.ref, note: (m.note ?? '').slice(0, 200), by, at: stamp() })));
}
const ledgerIds = (book: Book) => book.Ledger.map((m) => String(m.move_id));
const allocIds = (book: Book) => book.Allocations.map((m) => String(m.alloc_id));
const moveNo = (book: Book) => nextNo('MV', (book.Movements ?? []).map((r) => String(r.ref_no)).filter((r) => r.startsWith('MV-')));

export interface Upload { name: string; type: string; body: Buffer }
const OK_TYPES = /^(application\/pdf|image\/(jpeg|png|webp)|text\/csv|application\/vnd\.(openxmlformats-officedocument\.spreadsheetml\.sheet|ms-excel))$/;
export function uploadProblem(f: Upload | null, what: string, required: boolean): string | null {
  if (!f) return required ? `Attach the ${what}.` : null;
  if (f.body.length > 10 * 1024 * 1024) return `The ${what} is larger than 10 MB.`;
  if (!OK_TYPES.test(f.type)) return `The ${what} must be a PDF, an image, or an Excel or CSV file.`;
  return null;
}

export interface BookingInput { platform: string; entity: string; po: string; invoiceNo: string; invoiceDate: string; ewayBill: string; appointmentId: string; appointmentDate: string; appointmentTime: string; shipTo: string; notes: string; lines: LineIn[] }
/** Books a shipment plan: the stock is blocked from this moment. `allowed` limits a client POC to their platforms. */
export const bookShipment = (by: string, input: BookingInput, files: { plan: Upload | null; invoice: Upload | null; eway: Upload | null }, allowed: string[] | null) => inTurn(async () => {
  const { book, pool } = await fresh();
  if (allowed && allowed.length && !allowed.includes(input.platform)) throw new PoolError('You can book shipments only for your own platform.');
  if (input.entity && !pool.entities.includes(input.entity)) throw new PoolError('Choose the billing company.');
  if (!input.entity) throw new PoolError('Choose the billing company (Jins, Nibit or Brandex).');
  if (!input.invoiceNo.trim()) throw new PoolError('Enter the invoice number.');
  for (const [d, what] of [[input.invoiceDate, 'invoice date'], [input.appointmentDate, 'appointment date']] as const) if (d && !isDay(d)) throw new PoolError(`The ${what} is not a date.`);
  const problem = bookingProblem(pool, input.platform, input.lines) ?? uploadProblem(files.plan, 'shipment plan', true) ?? uploadProblem(files.invoice, 'invoice', true) ?? uploadProblem(files.eway, 'e-way bill', true);
  if (problem) throw new PoolError(problem);
  const no = nextNo('SHP', book.Shipments.map((s) => String(s.shipment_no)));
  const saved: Record<string, string> = {};
  for (const [k, f] of Object.entries(files)) if (f) saved[k] = fileRef(await saveDocument(f.name, f.type, f.body, no), f.name);
  const lines = bookingLines(input.lines);
  await appendRows('Shipment_Lines', lines.map((l): Row => ({ shipment_no: no, item_code: l.code, qty_planned: l.qty, qty_dispatched: '', qty_received: '', note: '' })));
  await appendRows('Shipments', [{
    shipment_no: no, status: 'PLANNED', platform: input.platform, entity: input.entity, po_number: input.po.trim(), invoice_no: input.invoiceNo.trim(), invoice_date: input.invoiceDate, eway_bill: input.ewayBill.trim(),
    appointment_id: input.appointmentId.trim(), appointment_date: input.appointmentDate, appointment_time: input.appointmentTime.trim(), ship_from: 'BBONE Bangalore', ship_to: input.shipTo.trim(),
    planned_on: today(), plan_file: saved.plan ?? '', invoice_file: saved.invoice ?? '', eway_file: saved.eway ?? '', notes: input.notes.trim().slice(0, 500), created_by: by, created_at: stamp(),
  }]);
  return no;
});

/** Sets stock aside for a platform (+) or releases it (-). */
export const allocate = (by: string, code: string, platform: string, qty: number, note: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  const problem = allocationProblem(pool, code, platform, qty);
  if (problem) throw new PoolError(problem);
  const ref = moveNo(book);
  await appendRows('Allocations', [{ alloc_id: nextId('A', allocIds(book)), date: today(), item_code: code, platform, qty, note: note.trim().slice(0, 200), by, at: stamp(), ref_no: ref }]);
  await logMoves(book, by, [{ date: today(), code, type: qty > 0 ? 'ALLOCATE' : 'RELEASE', qty: Math.abs(qty), from: qty > 0 ? GENERAL : platform, to: qty > 0 ? platform : GENERAL, ref, note }]);
});

const setShipment = (no: string, from: string, patch: Row) => updateRows('Shipments', (r) => (String(r.shipment_no) === no && String(r.status) === from ? { ...r, ...patch } : null));

/** The shipment leaves the warehouse: stock comes off the ledger and off the platform's allocation. */
export const dispatch = (by: string, no: string, a: { date: string; transporter: string; vehicle: string }) => inTurn(async () => {
  const { book, pool } = await fresh();
  const s = pool.shipments.find((x) => x.no === no);
  if (!s || s.status !== 'PLANNED') throw new PoolError('Only a planned shipment can be dispatched.');
  if (!isDay(a.date) || a.date > today()) throw new PoolError('Enter the date it left the warehouse (not in the future).');
  const stock = new Map(pool.items.map((i) => [i.code, i]));
  for (const l of s.lines) { const have = stock.get(l.code)?.onHand ?? 0; if (l.planned > have) throw new PoolError(`Not enough stock on hand of ${l.name || l.code}: ${have} in the warehouse, ${l.planned} in this plan. Receive the inward stock first, or cancel and re-plan.`); }
  if (!(await setShipment(no, 'PLANNED', { status: 'DISPATCHED', dispatched_on: a.date, transporter: a.transporter.trim(), vehicle_no: a.vehicle.trim(), updated_by: by, updated_at: stamp() }))) throw new PoolError('That shipment has just been changed by someone else. Reload and try again.');
  await updateRows('Shipment_Lines', (r) => (String(r.shipment_no) === no ? { ...r, qty_dispatched: r.qty_planned } : null));
  const moves = book.Ledger.map((m) => String(m.move_id)), allocs = book.Allocations.map((m) => String(m.alloc_id));
  await appendRows('Ledger', s.lines.map((l, i): Row => ({ move_id: nextId('M', moves, i), date: a.date, item_code: l.code, type: 'DISPATCH', sellable: -l.planned, unsellable: 0, platform: s.platform, ref_type: 'SHIPMENT', ref_no: no, note: [s.platform, s.po && `PO ${s.po}`].filter(Boolean).join(' · '), by, at: stamp() })));
  await appendRows('Allocations', s.lines.map((l, i): Row => ({ alloc_id: nextId('A', allocs, i), date: a.date, item_code: l.code, platform: s.platform, qty: -l.planned, note: `Used by ${no}`, by, at: stamp(), ref_no: no })));
  await logMoves(book, by, s.lines.map((l) => ({ date: a.date, code: l.code, type: 'DISPATCH', qty: l.planned, from: s.platform, to: `Out · ${s.platform}`, ref: no, note: s.po ? `PO ${s.po}` : '' })));
});

/** The delivery GRN: what the platform's warehouse counted in. */
export const deliver = (by: string, no: string, a: { date: string; grnNo: string; received: Record<string, number>; notes: string }, grn: Upload | null) => inTurn(async () => {
  const { pool } = await fresh();
  const s = pool.shipments.find((x) => x.no === no);
  if (!s || s.status !== 'DISPATCHED') throw new PoolError('The delivery GRN can be entered only after the shipment has been dispatched.');
  if (!isDay(a.date) || a.date > today() || a.date < s.dispatchedOn) throw new PoolError('Enter the delivery date (on or after the dispatch date, not in the future).');
  if (!a.grnNo.trim()) throw new PoolError('Enter the GRN number.');
  const problem = uploadProblem(grn, 'GRN copy', false);
  if (problem) throw new PoolError(problem);
  for (const l of s.lines) { const q = a.received[l.code]; if (!Number.isInteger(q) || q < 0 || q > l.dispatched) throw new PoolError(`${l.name || l.code}: the received quantity must be between 0 and ${l.dispatched}.`); }
  const file = grn ? fileRef(await saveDocument(grn.name, grn.type, grn.body, no), grn.name) : '';
  const short = s.lines.filter((l) => a.received[l.code] < l.dispatched).map((l) => `${l.code} short by ${l.dispatched - a.received[l.code]}`);
  if (!(await setShipment(no, 'DISPATCHED', { status: 'DELIVERED', delivered_on: a.date, grn_no: a.grnNo.trim(), grn_file: file, notes: [s.notes, a.notes.trim(), short.length ? `GRN: ${short.join(', ')}` : ''].filter(Boolean).join(' | ').slice(0, 900), updated_by: by, updated_at: stamp() }))) throw new PoolError('That shipment has just been changed by someone else. Reload and try again.');
  await updateRows('Shipment_Lines', (r) => (String(r.shipment_no) === no ? { ...r, qty_received: a.received[String(r.item_code)] ?? '' } : null));
});

/** Cancels a plan that has not left yet: its stock is free again. */
export const cancelPlan = (by: string, no: string, allowed: string[] | null) => inTurn(async () => {
  const { pool } = await fresh();
  const s = pool.shipments.find((x) => x.no === no);
  if (!s || s.status !== 'PLANNED' || (allowed && allowed.length && !allowed.includes(s.platform))) throw new PoolError('Only a planned shipment can be cancelled.');
  await setShipment(no, 'PLANNED', { status: 'CANCELLED', updated_by: by, updated_at: stamp() });
});

export interface ReceiveInput { inwardNo: string; supplier: string; invoiceNo: string; invoiceDate: string; date: string; grnNo: string; notes: string; lines: { code: string; invoiced: number; received: number; unsellable: number; platform?: string }[] }
/** Stock counted into the warehouse: an expected inward, or a new one. Adds to the ledger. */
export const receiveInward = (by: string, a: ReceiveInput) => inTurn(async () => {
  const { book, pool } = await fresh();
  if (!isDay(a.date) || a.date > today()) throw new PoolError('Enter the date the stock was received (not in the future).');
  const known = new Set(pool.items.map((i) => i.code));
  const lines = a.lines.filter((l) => l.code && (l.received > 0 || l.unsellable > 0 || l.invoiced > 0));
  if (!lines.length) throw new PoolError('Add at least one product with a quantity.');
  for (const l of lines) {
    if (!known.has(l.code)) throw new PoolError(`${l.code} is not in the item list.`);
    if (![l.invoiced, l.received, l.unsellable].every((q) => Number.isInteger(q) && q >= 0) || l.unsellable > l.received) throw new PoolError(`${l.code}: enter whole numbers; unsellable cannot be more than received.`);
    if (l.platform && !pool.platforms.includes(l.platform)) throw new PoolError(`${l.platform} is not a platform location of this warehouse.`);
  }
  // where the good units go: the line's choice, else what the client said when creating the shipment
  const planned = new Map((pool.inwards.find((i) => i.no === a.inwardNo)?.lines ?? []).map((l) => [l.code, l.platform]));
  const dest = (code: string, given?: string) => (given !== undefined ? given : planned.get(code) ?? '');
  let no = a.inwardNo;
  if (no) {
    const existing = pool.inwards.find((i) => i.no === no);
    if (!existing || existing.status !== 'EXPECTED') throw new PoolError('That inward has already been received.');
    await updateRows('Inwards', (r) => (String(r.inward_no) === no ? { ...r, status: 'RECEIVED', received_on: a.date, grn_no: a.grnNo.trim() || no, notes: [r.notes, a.notes.trim()].filter(Boolean).join(' | '), by, at: stamp() } : null));
    const got = new Map(lines.map((l) => [l.code, l]));
    await updateRows('Inward_Lines', (r) => (String(r.inward_no) === no && got.has(String(r.item_code)) ? { ...r, qty_received: got.get(String(r.item_code))!.received, qty_unsellable: got.get(String(r.item_code))!.unsellable, platform: dest(String(r.item_code), got.get(String(r.item_code))!.platform) } : null));
    const had = new Set(existing.lines.map((l) => l.code));
    await appendRows('Inward_Lines', lines.filter((l) => !had.has(l.code)).map((l): Row => ({ inward_no: no, item_code: l.code, qty_invoiced: l.invoiced, boxes: '', qty_received: l.received, qty_unsellable: l.unsellable, platform: dest(l.code, l.platform) })));
  } else {
    no = nextNo('IN', book.Inwards.map((s) => String(s.inward_no)));
    await appendRows('Inward_Lines', lines.map((l): Row => ({ inward_no: no, item_code: l.code, qty_invoiced: l.invoiced, boxes: '', qty_received: l.received, qty_unsellable: l.unsellable, platform: dest(l.code, l.platform) })));
    await appendRows('Inwards', [{ inward_no: no, status: 'RECEIVED', supplier: a.supplier.trim(), invoice_no: a.invoiceNo.trim(), invoice_date: a.invoiceDate, received_on: a.date, grn_no: a.grnNo.trim() || no, notes: a.notes.trim().slice(0, 500), by, at: stamp() }]);
  }
  const got = lines.filter((l) => l.received > 0), grn = a.grnNo.trim() ? `GRN ${a.grnNo.trim()}` : '';
  await appendRows('Ledger', got.map((l, i): Row => ({ move_id: nextId('M', ledgerIds(book), i), date: a.date, item_code: l.code, type: 'GRN', sellable: l.received - l.unsellable, unsellable: l.unsellable, platform: dest(l.code, l.platform), ref_type: 'INWARD', ref_no: no, note: grn, by, at: stamp(), bin: l.unsellable ? 'DAMAGED' : '' })));
  const toPlatform = got.filter((l) => dest(l.code, l.platform) && l.received > l.unsellable);
  await appendRows('Allocations', toPlatform.map((l, i): Row => ({ alloc_id: nextId('A', allocIds(book), i), date: a.date, item_code: l.code, platform: dest(l.code, l.platform), qty: l.received - l.unsellable, note: `Received in ${no}`, by, at: stamp(), ref_no: no })));
  await logMoves(book, by, got.flatMap((l) => [
    { date: a.date, code: l.code, type: 'GRN', qty: l.received - l.unsellable, from: `Inward ${no}`, to: dest(l.code, l.platform) || GENERAL, ref: no, note: grn },
    { date: a.date, code: l.code, type: 'GRN', qty: l.unsellable, from: `Inward ${no}`, to: badLocation('DAMAGED', dest(l.code, l.platform)), ref: no, note: [grn, 'damaged on arrival'].filter(Boolean).join(' · ') },
  ]));
  return no;
});

export interface ExpectInput { supplier: string; invoiceNo: string; invoiceDate: string; ewayBill: string; transporter: string; tracking: string; expectedOn: string; notes: string; lines: (LineIn & { boxes?: number; platform?: string })[] }
/** A shipment on its way to the Backbone warehouse, created by the client's team (or by Backbone for them). Adds no stock: the inward GRN does. */
export const expectInward = (by: string, a: ExpectInput, invoice: Upload | null, needInvoice: boolean) => inTurn(async () => {
  const { book, pool } = await fresh();
  if (!a.supplier.trim()) throw new PoolError('Choose who is sending the stock.');
  if (!a.invoiceNo.trim()) throw new PoolError('Enter the invoice number.');
  for (const [d, what] of [[a.invoiceDate, 'invoice date'], [a.expectedOn, 'expected date']] as const) if (d && !isDay(d)) throw new PoolError(`The ${what} is not a date.`);
  const problem = inwardProblem(pool, a.lines) ?? uploadProblem(invoice, 'invoice', needInvoice);
  if (problem) throw new PoolError(problem);
  if (pool.inwards.some((i) => i.status === 'EXPECTED' && i.invoiceNo.toLowerCase() === a.invoiceNo.trim().toLowerCase() && i.supplier === a.supplier.trim())) throw new PoolError(`A shipment with invoice ${a.invoiceNo.trim()} is already on its way to the warehouse.`);
  const no = nextNo('IN', book.Inwards.map((s) => String(s.inward_no)));
  const file = invoice ? fileRef(await saveDocument(invoice.name, invoice.type, invoice.body, no), invoice.name) : '';
  const boxes = new Map(a.lines.map((l) => [String(l.code).trim(), l.boxes])), dest = new Map(a.lines.map((l) => [String(l.code).trim(), l.platform ?? '']));
  await appendRows('Inward_Lines', bookingLines(a.lines).map((l): Row => ({ inward_no: no, item_code: l.code, qty_invoiced: l.qty, boxes: Number.isInteger(boxes.get(l.code)) && boxes.get(l.code)! > 0 ? boxes.get(l.code)! : '', qty_received: '', qty_unsellable: '', platform: dest.get(l.code) ?? '' })));
  await appendRows('Inwards', [{ inward_no: no, status: 'EXPECTED', supplier: a.supplier.trim(), invoice_no: a.invoiceNo.trim(), invoice_date: a.invoiceDate, eway_bill: a.ewayBill.trim(), transporter: a.transporter.trim(), tracking_no: a.tracking.trim(), expected_on: a.expectedOn, received_on: '', grn_no: '', notes: a.notes.trim().slice(0, 500), by: '', at: stamp(), invoice_file: file, created_by: by }]);
  return no;
});

/** Withdraws a shipment to the warehouse that has not been received yet. */
export const cancelInward = (by: string, no: string) => inTurn(async () => {
  const { pool } = await fresh();
  if (pool.inwards.find((i) => i.no === no)?.status !== 'EXPECTED') throw new PoolError('Only a shipment that has not been received yet can be cancelled.');
  await updateRows('Inwards', (r) => (String(r.inward_no) === no && String(r.status) === 'EXPECTED' ? { ...r, status: 'CANCELLED', by, at: stamp() } : null));
});

export interface DailyInput { date: string; channel: string; entity: string; orders: number; note: string; lines: LineIn[] }
/** One day's Easy Ship, Website or CRED dispatch: the stock leaves the warehouse and comes off the channel's platform. */
export const dailyDispatch = (by: string, a: DailyInput) => inTurn(async () => {
  const { book, pool } = await fresh();
  if (!isDay(a.date) || a.date > today()) throw new PoolError('Enter the dispatch date (not in the future).');
  if (a.entity && !pool.entities.includes(a.entity)) throw new PoolError('Choose the billing company.');
  if (!Number.isInteger(a.orders) || a.orders < 0) throw new PoolError('Enter the number of orders as a whole number.');
  const problem = dailyProblem(pool, a.channel, a.lines);
  if (problem) throw new PoolError(problem);
  const platform = channelPlatform(pool.platforms, a.channel), lines = bookingLines(a.lines);
  const no = nextNo('DD', (book.Dispatches ?? []).map((d) => String(d.dispatch_id).split('/')[0]));
  const moves = book.Ledger.map((m) => String(m.move_id)), allocs = book.Allocations.map((m) => String(m.alloc_id));
  book.Dispatches ??= [];
  await appendRows('Dispatches', lines.map((l, i): Row => ({ dispatch_id: `${no}/${i + 1}`, date: a.date, channel: a.channel, platform, entity: a.entity, item_code: l.code, qty: l.qty, orders: a.orders, note: a.note.trim().slice(0, 200), by, at: stamp() })));
  await appendRows('Ledger', lines.map((l, i): Row => ({ move_id: nextId('M', moves, i), date: a.date, item_code: l.code, type: 'DISPATCH', sellable: -l.qty, unsellable: 0, platform, ref_type: 'DAILY', ref_no: no, note: `${a.channel} daily dispatch`, by, at: stamp() })));
  await appendRows('Allocations', lines.map((l, i): Row => ({ alloc_id: nextId('A', allocs, i), date: a.date, item_code: l.code, platform, qty: -l.qty, note: `Used by ${no} (${a.channel})`, by, at: stamp(), ref_no: no })));
  await logMoves(book, by, lines.map((l) => ({ date: a.date, code: l.code, type: 'DAILY', qty: l.qty, from: platform, to: `Out · ${platform}`, ref: no, note: `${a.channel} daily dispatch` })));
  return no;
});

const draftNo = (book: Book) => {
  let n = (book.Order_Drafts ?? []).reduce((m, r) => Math.max(m, Number(String(r.draft_id).replace(/\D/g, '')) || 0), 0);
  return () => `OD${String(++n).padStart(6, '0')}`;
};

/** Orders pulled from Shiprocket or EasyEcom: the ones not seen before become drafts (takes no stock); the ones seen before get their courier status refreshed. */
export const addOrderDrafts = (by: string, pulled: OrderLine[], states: OrderState[] = [], ours: string[] = []) => inTurn(async () => {
  const { book } = await fresh();
  book.Order_Drafts ??= [];
  const had = readDrafts(book.Order_Drafts);
  const changes = statusChanges(had, states);
  const where = new Map(states.filter((x) => x.pickup).map((x) => [`${x.source}|${x.orderId}`, x.pickup!]));
  // Orders from a pickup location that is not our warehouse: waiting drafts are left out (no stock), new ones not added.
  const other = otherPickupDrafts(had, states, ours);
  const updated = (changes.size || where.size) ? await updateRows('Order_Drafts', (r) => {
    const id = String(r.draft_id), c = changes.get(id), p = String(r.pickup ?? '') || where.get(`${r.source}|${r.order_id}`) || '', away = other.get(id);
    if (!c && !away && p === String(r.pickup ?? '')) return null;
    return { ...r, ...(c ? { status_src: c.statusSrc, awb: c.awb } : {}), pickup: p, ...(away ? { status: 'SKIPPED', by, at: stamp() } : {}) };
  }) : 0;
  const add = newLines(had, pulled.filter((l) => isOurPickup(l.pickup, ours) && afterOpening(l)));
  const next = draftNo(book), at = stamp();
  await appendRows('Order_Drafts', add.map((l): Row => ({ draft_id: next(), source: l.source, channel: l.channel, order_id: l.orderId, order_no: l.orderNo, awb: l.awb, status_src: l.statusSrc, shipped_on: l.shippedOn, sku: l.sku, product: l.product, qty: l.qty, status: 'DRAFT', dispatch_no: '', pulled_at: at, by, at, pickup: l.pickup ?? '' })));
  return { leftOut: other.size, added: add.length, orders: new Set(add.map((l) => `${l.source}|${l.orderId}`)).size, updated };
});

/** Remembers which warehouse item(s) a marketplace SKU is. A combo lists several items with their units per combo. */
export const mapSku = (by: string, sku: string, items: { code: string; per: number }[]) => inTurn(async () => {
  const { book, pool } = await fresh();
  const k = skuKey(sku);
  if (!k) throw new PoolError('Which SKU?');
  const known = new Set(pool.items.map((i) => i.code));
  const clean = items.filter((i) => i.code);
  if (!clean.length) throw new PoolError('Choose at least one warehouse product.');
  for (const i of clean) {
    if (!known.has(i.code)) throw new PoolError(`${i.code} is not in the item list.`);
    if (!Number.isInteger(i.per) || i.per < 1 || i.per > 100) throw new PoolError('Units per SKU must be a whole number from 1 to 100.');
  }
  book.Sku_Map ??= [];
  book.Sku_Map = book.Sku_Map.filter((r) => skuKey(String(r.sku)) !== k);
  await appendRows('Sku_Map', clean.map((i): Row => ({ sku: sku.trim(), item_code: i.code, qty_per: i.per, by, at: stamp() })));
  // appendRows marks the sheet changed; the filter above already took the old rows out
});

/** One day of one channel's drafts becomes one Daily dispatch (stock off), once every SKU is matched. */
export const confirmDay = (by: string, date: string, channel: string, entity: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  const drafts = readDrafts(book.Order_Drafts ?? []);
  const plan = planDay(drafts, date, channel, readSkuMap(book.Sku_Map ?? []), new Set(pool.items.map((i) => i.code)));
  if (!plan.draftIds.length) throw new PoolError('There are no pulled orders waiting for that day and channel.');
  if (plan.unmatched.length) throw new PoolError(`Match these SKUs to warehouse products first: ${plan.unmatched.join(', ')}.`);
  if (entity && !pool.entities.includes(entity)) throw new PoolError('Choose the billing company.');
  const problem = dailyProblem(pool, channel, plan.lines);
  if (problem) throw new PoolError(problem);
  const platform = channelPlatform(pool.platforms, channel);
  const no = nextNo('DD', (book.Dispatches ?? []).map((d) => String(d.dispatch_id).split('/')[0]));
  const moves = book.Ledger.map((m) => String(m.move_id)), allocs = book.Allocations.map((m) => String(m.alloc_id));
  book.Dispatches ??= [];
  const src = channel === 'CRED' ? 'EasyEcom' : 'Shiprocket';
  await appendRows('Dispatches', plan.lines.map((l, i): Row => ({ dispatch_id: `${no}/${i + 1}`, date, channel, platform, entity, item_code: l.code, qty: l.qty, orders: plan.orders, note: `${plan.orders} ${src} orders, confirmed`, by, at: stamp() })));
  await appendRows('Ledger', plan.lines.map((l, i): Row => ({ move_id: nextId('M', moves, i), date, item_code: l.code, type: 'DISPATCH', sellable: -l.qty, unsellable: 0, platform, ref_type: 'DAILY', ref_no: no, note: `${channel} daily dispatch (${src})`, by, at: stamp() })));
  await appendRows('Allocations', plan.lines.map((l, i): Row => ({ alloc_id: nextId('A', allocs, i), date, item_code: l.code, platform, qty: -l.qty, note: `Used by ${no} (${channel})`, by, at: stamp(), ref_no: no })));
  await logMoves(book, by, plan.lines.map((l) => ({ date, code: l.code, type: 'DAILY', qty: l.qty, from: platform, to: `Out · ${platform}`, ref: no, note: `${channel} daily dispatch (${src})` })));
  const ids = new Set(plan.draftIds);
  await updateRows('Order_Drafts', (r) => (ids.has(String(r.draft_id)) ? { ...r, status: 'CONFIRMED', dispatch_no: no, by, at: stamp() } : null));
  return { no, orders: plan.orders, units: plan.lines.reduce((t, l) => t + l.qty, 0) };
});

/** Leaves pulled orders out (a test order, a duplicate): they take no stock and are not pulled again. */
export const skipDrafts = (by: string, ids: string[]) => inTurn(async () => {
  await fresh();
  const set = new Set(ids);
  const n = await updateRows('Order_Drafts', (r) => (set.has(String(r.draft_id)) && String(r.status) === 'DRAFT' ? { ...r, status: 'SKIPPED', by, at: stamp() } : null));
  if (!n) throw new PoolError('Those orders are no longer waiting.');
  return n;
});

/** Takes back a Daily dispatch entered by mistake: the stock returns to the warehouse and to the platform. Orders it confirmed go back to waiting. */
export const reverseDaily = (by: string, no: string) => inTurn(async () => {
  const { book } = await fresh();
  const rows = (book.Dispatches ?? []).filter((d) => String(d.dispatch_id).split('/')[0] === no);
  if (!rows.length) throw new PoolError('That daily dispatch was not found.');
  if (rows.some((r) => String(r.reversed_at ?? ''))) throw new PoolError('That daily dispatch has already been taken back.');
  const moves = book.Ledger.map((m) => String(m.move_id)), allocs = book.Allocations.map((m) => String(m.alloc_id)), d = today();
  await appendRows('Ledger', rows.map((r, i): Row => ({ move_id: nextId('M', moves, i), date: d, item_code: String(r.item_code), type: 'REVERSAL', sellable: Number(r.qty), unsellable: 0, platform: String(r.platform), ref_type: 'DAILY', ref_no: no, note: `Taken back: ${no}`, by, at: stamp() })));
  await appendRows('Allocations', rows.map((r, i): Row => ({ alloc_id: nextId('A', allocs, i), date: d, item_code: String(r.item_code), platform: String(r.platform), qty: Number(r.qty), note: `Taken back: ${no}`, by, at: stamp(), ref_no: no })));
  await logMoves(book, by, rows.map((r) => ({ date: d, code: String(r.item_code), type: 'REVERSAL', qty: Number(r.qty), from: `Out · ${String(r.platform)}`, to: String(r.platform), ref: no, note: `Taken back: ${no}` })));
  await updateRows('Dispatches', (r) => (String(r.dispatch_id).split('/')[0] === no ? { ...r, reversed_by: by, reversed_at: stamp() } : null));
  await updateRows('Order_Drafts', (r) => (String(r.dispatch_no) === no ? { ...r, status: 'DRAFT', dispatch_no: '', by, at: stamp() } : null));
  return no;
});

/* ---------------- Products ---------------- */

/** Adds a product to the master list. A client's product can be used at once and shows as "added by client" until Backbone checks it. */
export const addItem = (by: string, a: ItemInput, fromClient: boolean) => inTurn(async () => {
  const { book } = await fresh();
  const made = newItem(book.Items, a, by, stamp(), fromClient);
  if ('error' in made) throw new PoolError(made.error);
  await appendRows('Items', [made.row]);
  return String(made.row.item_code);
});

/** Backbone corrects a product's details (its item code stays) and marks it checked. */
export const editItem = (by: string, code: string, a: ItemInput & { active?: boolean }) => inTurn(async () => {
  const { book } = await fresh();
  const row = book.Items.find((r) => String(r.item_code) === code);
  if (!row) throw new PoolError('That product was not found.');
  const made = newItem(book.Items.filter((r) => r !== row), a, String(row.added_by ?? ''), String(row.added_at ?? ''), false, code);
  if ('error' in made) throw new PoolError(made.error);
  await updateRows('Items', (r) => (r === row ? { ...row, ...made.row, item_code: code, uom: row.uom || 'PCS', active: a.active === false ? 'no' : 'yes', added_by: row.added_by ?? '', added_at: row.added_at ?? '', review: '' } : null));
  void by;
});

/* ---------------- Locations ---------------- */

/** Moves sellable stock from one location to another (Not allocated, Amazon, Flipkart, D2C, CRED, ...). */
export const moveStock = (by: string, code: string, from: string, to: string, qty: number, note: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  const problem = moveProblem(pool, code, from, to, qty);
  if (problem) throw new PoolError(problem);
  const ref = moveNo(book), d = today(), rows: Row[] = [];
  if (from !== GENERAL) rows.push({ date: d, item_code: code, platform: from, qty: -qty });
  if (to !== GENERAL) rows.push({ date: d, item_code: code, platform: to, qty });
  await appendRows('Allocations', rows.map((r, i): Row => ({ alloc_id: nextId('A', allocIds(book), i), ...r, note: `${from} → ${to}${note.trim() ? `: ${note.trim()}` : ''}`.slice(0, 200), by, at: stamp(), ref_no: ref })));
  await logMoves(book, by, [{ date: d, code, type: from === GENERAL ? 'ALLOCATE' : to === GENERAL ? 'RELEASE' : 'MOVE', qty, from, to, ref, note: note.trim() }]);
  return ref;
});

/** Sellable units found damaged: out of sellable stock (and its platform), into "Damaged · <platform>". */
export const markDamaged = (by: string, code: string, from: string, platform: string, qty: number, note: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  const tag = from !== GENERAL ? from : platform;
  const problem = damageProblem(pool, code, from, tag, qty);
  if (problem) throw new PoolError(problem);
  const ref = moveNo(book), d = today();
  await appendRows('Ledger', [{ move_id: nextId('M', ledgerIds(book)), date: d, item_code: code, type: 'DAMAGE', sellable: -qty, unsellable: qty, platform: tag, ref_type: 'MOVE', ref_no: ref, note: note.trim().slice(0, 200), by, at: stamp(), bin: 'DAMAGED' }]);
  if (from !== GENERAL) await appendRows('Allocations', [{ alloc_id: nextId('A', allocIds(book)), date: d, item_code: code, platform: from, qty: -qty, note: `Marked damaged (${ref})`, by, at: stamp(), ref_no: ref }]);
  await logMoves(book, by, [{ date: d, code, type: 'DAMAGE', qty, from, to: badLocation('DAMAGED', tag), ref, note: note.trim() }]);
  return ref;
});

/** Units returned by a platform (customer return, RTO, FC removal): into "Returns · <platform>" until they are inspected. */
export const recordReturn = (by: string, code: string, platform: string, qty: number, refNo: string, date: string, note: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  const problem = returnProblem(pool, code, platform, qty);
  if (problem) throw new PoolError(problem);
  if (!isDay(date) || date > today()) throw new PoolError('Enter the date the return arrived (not in the future).');
  const ref = moveNo(book), text = [refNo.trim() && `Ref ${refNo.trim()}`, note.trim()].filter(Boolean).join(' · ');
  await appendRows('Ledger', [{ move_id: nextId('M', ledgerIds(book)), date, item_code: code, type: 'RETURN', sellable: 0, unsellable: qty, platform, ref_type: 'RETURN', ref_no: ref, note: text.slice(0, 200), by, at: stamp(), bin: 'RETURNS' }]);
  await logMoves(book, by, [{ date, code, type: 'RETURN', qty, from: `Returned by ${platform}`, to: badLocation('RETURNS', platform), ref, note: text }]);
  return ref;
});

/** The result of inspecting damaged or returned units: back to sellable, to Damaged, disposed, or sent back to the client. */
export const inspect = (by: string, a: { code: string; bin: Bin; platform: string; qty: number; outcome: Outcome; to: string; note: string }) => inTurn(async () => {
  const { book, pool } = await fresh();
  const problem = inspectProblem(pool, a.code, a.bin, a.platform, a.qty, a.outcome, a.to);
  if (problem) throw new PoolError(problem);
  const ref = moveNo(book), d = today(), from = badLocation(a.bin, a.platform), note = a.note.trim().slice(0, 200);
  const out: Row = { move_id: nextId('M', ledgerIds(book)), date: d, item_code: a.code, type: 'INSPECT', sellable: 0, unsellable: -a.qty, platform: a.platform, ref_type: 'INSPECT', ref_no: ref, note, by, at: stamp(), bin: a.bin };
  const rows: Row[] = [out];
  let to = '';
  if (a.outcome === 'SELLABLE') { out.sellable = a.qty; to = a.to; }
  else if (a.outcome === 'DAMAGED') { rows.push({ ...out, move_id: nextId('M', ledgerIds(book), 1), unsellable: a.qty, bin: 'DAMAGED' }); to = badLocation('DAMAGED', a.platform); }
  else to = a.outcome === 'DISPOSE' ? 'Disposed' : 'Sent back to client';
  await appendRows('Ledger', rows);
  if (a.outcome === 'SELLABLE' && a.to !== GENERAL) await appendRows('Allocations', [{ alloc_id: nextId('A', allocIds(book)), date: d, item_code: a.code, platform: a.to, qty: a.qty, note: `Back to sellable after inspection (${ref})`, by, at: stamp(), ref_no: ref }]);
  await logMoves(book, by, [{ date: d, code: a.code, type: a.outcome === 'DISPOSE' ? 'DISPOSE' : a.outcome === 'TO_CLIENT' ? 'TO_CLIENT' : 'INSPECT', qty: a.qty, from, to, ref, note }]);
  return ref;
});

/** One-time: the shared "D2C & CRED" location becomes D2C (all its stock), and CRED starts empty. Planned shipments follow. */
export const splitD2C = (by: string) => inTurn(async () => {
  const { book, pool } = await fresh();
  if (!book.Platforms.some((p) => String(p.platform) === OLD_D2C && !/^(no|false|0)$/i.test(String(p.active)))) throw new PoolError('D2C and CRED are already separate.');
  const ref = moveNo(book), d = today();
  const held = pool.items.map((i) => ({ code: i.code, qty: i.platforms[OLD_D2C]?.allocated ?? 0 })).filter((x) => x.qty !== 0);
  await appendRows('Allocations', held.flatMap((x) => [{ item_code: x.code, platform: OLD_D2C, qty: -x.qty }, { item_code: x.code, platform: 'D2C', qty: x.qty }]).map((r, i): Row => ({ alloc_id: nextId('A', allocIds(book), i), date: d, ...r, note: 'Split of D2C & CRED: all to D2C', by, at: stamp(), ref_no: ref })));
  await logMoves(book, by, held.filter((x) => x.qty > 0).map((x) => ({ date: d, code: x.code, type: 'SPLIT', qty: x.qty, from: OLD_D2C, to: 'D2C', ref, note: 'D2C and CRED are now separate locations' })));
  const planned = await updateRows('Shipments', (r) => (String(r.platform) === OLD_D2C && String(r.status) === 'PLANNED' ? { ...r, platform: 'D2C', updated_by: by, updated_at: stamp() } : null));
  await updateRows('Platforms', (r) => (String(r.platform) === OLD_D2C ? { ...r, active: 'no' } : ['D2C', 'CRED'].includes(String(r.platform)) ? { ...r, active: 'yes' } : null));
  const have = new Set(book.Platforms.map((p) => String(p.platform)));
  await appendRows('Platforms', ['D2C', 'CRED'].filter((p) => !have.has(p)).map((p): Row => ({ platform: p, active: 'yes' })));
  return { products: held.length, units: held.reduce((t, x) => t + x.qty, 0), planned };
});

/**
 * Undoes one entry made by mistake (a GRN, a move, damage, a return, an inspection, a shipment's dispatch): every
 * Ledger and Allocations row it wrote gets an opposite row, and its moves are logged back. Nothing is deleted, so the
 * register shows the entry and its undo. Refused if later entries already used the stock it added.
 */
export const undoEntry = (by: string, ref: string, reason: string) => inTurn(async () => {
  const { book } = await fresh();
  const why = reason.trim();
  if (why.length < 3) throw new PoolError('Say why this entry is being undone.');
  const problem = undoProblem(book, ref);
  if (problem) throw new PoolError(problem);
  const d = today(), note = `Undo ${ref}: ${why}`.slice(0, 200);
  const since = lastUndo(book, ref), live = (r: Row) => String(r.ref_no) === ref && String(r.at ?? '') > since;
  const ledger = book.Ledger.filter((r) => live(r) && String(r.type) !== 'UNDO');
  const allocs = book.Allocations.filter((r) => live(r) && !/^Undo /.test(String(r.note)));
  const moves = (book.Movements ?? []).filter((r) => live(r) && String(r.type) !== 'UNDO');
  const newLedger = ledger.map((r, i): Row => ({ move_id: nextId('M', ledgerIds(book), i), date: d, item_code: r.item_code, type: 'UNDO', sellable: -Number(r.sellable || 0), unsellable: -Number(r.unsellable || 0), platform: r.platform ?? '', ref_type: 'UNDO', ref_no: ref, note, by, at: stamp(), bin: r.bin ?? '' }));
  const newAllocs = allocs.map((r, i): Row => ({ alloc_id: nextId('A', allocIds(book), i), date: d, item_code: r.item_code, platform: r.platform, qty: -Number(r.qty || 0), note, by, at: stamp(), ref_no: ref }));
  // the stock must still be there to take back
  const after = buildPool({ ...book, Ledger: [...book.Ledger, ...newLedger], Allocations: [...book.Allocations, ...newAllocs] });
  const before = new Map(buildPool(book).items.map((i) => [i.code, i]));
  for (const code of new Set([...ledger, ...allocs].map((r) => String(r.item_code)))) {
    const a = after.items.find((i) => i.code === code), b = before.get(code);
    if (!a || !b) continue;
    const name = a.name || code;
    if (a.onHand < 0 && a.onHand < b.onHand) throw new PoolError(`Cannot undo ${ref}: ${name} would go below zero in the warehouse. Later entries already used this stock.`);
    if (a.unallocated < 0 && a.unallocated < b.unallocated) throw new PoolError(`Cannot undo ${ref}: ${name} would be allocated beyond its stock. Move it back to Not allocated first.`);
    for (const [p, x] of Object.entries(a.platforms)) if (x.free < 0 && x.free < (b.platforms[p]?.free ?? 0)) throw new PoolError(`Cannot undo ${ref}: ${name} on ${p} is already blocked in a shipment plan or used.`);
    for (const [k, q] of Object.entries(a.bad)) if (q < 0) throw new PoolError(`Cannot undo ${ref}: the ${name} units it put in ${k.replace('|', ' · ') || 'Damaged'} have already been inspected or moved.`);
  }
  await appendRows('Ledger', newLedger);
  await appendRows('Allocations', newAllocs);
  await logMoves(book, by, moves.map((m) => ({ date: d, code: String(m.item_code), type: 'UNDO', qty: Number(m.qty), from: String(m.to_loc), to: String(m.from_loc), ref, note })));
  if (ref.startsWith('IN-')) {
    const w = book.Inwards.find((r) => String(r.inward_no) === ref);
    const wasExpected = !!String(w?.created_by ?? '') || !!String(w?.expected_on ?? '');
    await updateRows('Inwards', (r) => (String(r.inward_no) === ref ? { ...r, status: wasExpected ? 'EXPECTED' : 'CANCELLED', received_on: '', grn_no: '', notes: [r.notes, note].filter(Boolean).join(' | ').slice(0, 900), by, at: stamp() } : null));
    await updateRows('Inward_Lines', (r) => (String(r.inward_no) === ref ? { ...r, qty_received: '', qty_unsellable: '' } : null));
  }
  if (ref.startsWith('SHP-')) {
    await updateRows('Shipments', (r) => (String(r.shipment_no) === ref ? { ...r, status: 'PLANNED', dispatched_on: '', notes: [r.notes, note].filter(Boolean).join(' | ').slice(0, 900), updated_by: by, updated_at: stamp() } : null));
    await updateRows('Shipment_Lines', (r) => (String(r.shipment_no) === ref ? { ...r, qty_dispatched: '' } : null));
  }
  return ref;
});
