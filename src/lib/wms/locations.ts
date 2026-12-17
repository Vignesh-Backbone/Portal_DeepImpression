/**
 * Warehouse locations, products and the movement register of the shared pool.
 *
 * Locations:
 *   sellable    "Not allocated" (general stock) and one location per platform (Amazon, Flipkart, D2C, CRED, ...).
 *               A platform's location is its allocation, so these are still worked out from the Allocations tab.
 *   unsellable  "Damaged · <platform>" and "Returns · <platform>", from the Ledger's unsellable column with its `bin`
 *               (DAMAGED or RETURNS) and `platform`. Older rows without them count as "Damaged · Not set".
 * Every action from now on also writes a Movements row (from -> to), which is what the reports read. Rows made
 * before the Movements tab existed are turned into the same shape from the Ledger and Allocations.
 * No network here, so it can be tested on its own.
 */
import type { Row } from '@/lib/wms/pool';

export const GENERAL = 'Not allocated';
export const BINS = ['DAMAGED', 'RETURNS'] as const;
export type Bin = (typeof BINS)[number];
export const NOT_SET = 'Not set';

const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => String(v ?? '').trim();

export const binOf = (v: unknown): Bin => (str(v).toUpperCase() === 'RETURNS' ? 'RETURNS' : 'DAMAGED');
/** "Damaged · Amazon", "Returns · Flipkart", "Damaged · Not set". */
export const badLocation = (bin: Bin, platform: string) => `${bin === 'RETURNS' ? 'Returns' : 'Damaged'} · ${platform || NOT_SET}`;
export const badKey = (bin: Bin, platform: string) => `${bin}|${platform}`;
export const parseBadKey = (key: string): { bin: Bin; platform: string } => { const i = key.indexOf('|'); return { bin: binOf(key.slice(0, i)), platform: i < 0 ? '' : key.slice(i + 1) }; };

/** Unsellable units per product and bucket ("DAMAGED|Amazon" -> 4). */
export function unsellableBuckets(ledger: Row[]): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  for (const m of ledger) {
    const q = num(m.unsellable);
    if (!q) continue;
    const code = str(m.item_code), k = badKey(binOf(m.bin), str(m.platform));
    const r = out.get(code) ?? {};
    r[k] = (r[k] ?? 0) + q;
    out.set(code, r);
  }
  return out;
}

/* ---------------- Movement register ---------------- */

export const MOVE_TYPES: Record<string, string> = {
  OPENING: 'Opening stock', GRN: 'Inward GRN', ALLOCATE: 'Allocated', RELEASE: 'Released', MOVE: 'Moved', DISPATCH: 'Shipment dispatched',
  DAILY: 'Daily dispatch', REVERSAL: 'Taken back', DAMAGE: 'Marked damaged', RETURN: 'Return received', INSPECT: 'Inspected',
  DISPOSE: 'Disposed', TO_CLIENT: 'Sent back to client', SPLIT: 'Location split', ADJUST: 'Adjustment', UNDO: 'Undone',
};
export interface Movement { id: string; date: string; at: string; code: string; name: string; type: string; qty: number; from: string; to: string; ref: string; note: string; by: string; /** staff may undo this entry */ undo?: boolean }

const fromMovementRow = (r: Row, names: Map<string, string>): Movement => ({ id: str(r.move_no), date: str(r.date), at: str(r.at), code: str(r.item_code), name: names.get(str(r.item_code)) ?? '', type: str(r.type), qty: num(r.qty), from: str(r.from_loc), to: str(r.to_loc), ref: str(r.ref_no), note: str(r.note), by: str(r.by) });

/** The rows written before the Movements tab, as moves. A dispatch's (or take-back's) allocation row is part of its ledger row, so it is not repeated. */
function legacyMoves(ledger: Row[], allocations: Row[], names: Map<string, string>, before: string): Movement[] {
  const out: Movement[] = [];
  const old = (r: Row) => !before || !str(r.at) || str(r.at) < before;
  const base = (r: Row, id: string) => ({ id, date: str(r.date), at: str(r.at), code: str(r.item_code), name: names.get(str(r.item_code)) ?? '', ref: str(r.ref_no), note: str(r.note), by: str(r.by) });
  for (const r of ledger.filter(old)) {
    const type = str(r.type).toUpperCase(), s = num(r.sellable), u = num(r.unsellable), p = str(r.platform), id = str(r.move_id);
    const bad = badLocation(binOf(r.bin), p);
    if (type === 'DISPATCH' && s) out.push({ ...base(r, id), type: str(r.ref_type) === 'DAILY' ? 'DAILY' : 'DISPATCH', qty: -s, from: p || GENERAL, to: `Out · ${p || 'shipment'}` });
    else if (type === 'REVERSAL' && s) out.push({ ...base(r, id), type: 'REVERSAL', qty: s, from: 'Taken back', to: p || GENERAL });
    else {
      const source = type === 'OPENING' ? 'Opening stock' : type === 'GRN' ? `Inward ${str(r.ref_no)}`.trim() : 'Adjustment';
      const kind = type === 'OPENING' || type === 'GRN' ? type : 'ADJUST';
      if (s) out.push({ ...base(r, id), type: kind, qty: Math.abs(s), from: s > 0 ? source : GENERAL, to: s > 0 ? GENERAL : source });
      if (u) out.push({ ...base(r, `${id}u`), type: kind, qty: Math.abs(u), from: u > 0 ? source : bad, to: u > 0 ? bad : source });
    }
  }
  for (const a of allocations.filter(old)) {
    const note = str(a.note), q = num(a.qty), p = str(a.platform);
    if (!q || /^(Used by|Taken back)/.test(note)) continue;
    out.push({ id: str(a.alloc_id), date: str(a.date), at: str(a.at), code: str(a.item_code), name: names.get(str(a.item_code)) ?? '', type: q > 0 ? 'ALLOCATE' : 'RELEASE', qty: Math.abs(q), from: q > 0 ? GENERAL : p, to: q > 0 ? p : GENERAL, ref: str(a.ref_no), note, by: str(a.by) });
  }
  return out;
}

/** Every movement, newest first: the Movements tab, plus the older rows put in the same shape. */
export function buildMovements(movements: Row[], ledger: Row[], allocations: Row[], names: Map<string, string>): Movement[] {
  const rows = movements.filter((r) => str(r.move_no));
  const start = rows.reduce((m, r) => (str(r.at) && (!m || str(r.at) < m) ? str(r.at) : m), '');
  const all = [...legacyMoves(ledger, allocations, names, start), ...rows.map((r) => fromMovementRow(r, names))];
  return all.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** The locations a set of platforms may see in the register: their own sellable, damaged and returns locations. */
export const touchesPlatforms = (m: Movement, platforms: string[]) => platforms.some((p) => [m.from, m.to].some((l) => l === p || l === `Out · ${p}` || l.endsWith(` · ${p}`)));

/** The register as CSV, for the report download. */
export function movementsCsv(moves: Movement[]): string {
  const cell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Date', 'Reference', 'Type', 'Product code', 'Product', 'Units', 'From', 'To', 'Note', 'By'];
  return [head, ...moves.map((m) => [m.date, m.ref, MOVE_TYPES[m.type] ?? m.type, m.code, m.name, m.qty, m.from, m.to, m.note, m.by])].map((r) => r.map(cell).join(',')).join('\n');
}

/* ---------------- Products ---------------- */

export interface ItemInput { asin: string; fsn: string; sellerSku: string; ean: string; hsn: string; name: string; brand: string; category: string; mrp: string | number; unitsPerBox: string | number; reorder: string | number }
const ids = (r: Row) => [...str(r.item_code).split('/'), str(r.fsn), str(r.seller_sku)].map((x) => x.trim().toUpperCase()).filter(Boolean);

/** The item code a new product gets (its ASIN, else FSN, else seller SKU) and its sheet row, or why it cannot be added. */
export function newItem(rows: Row[], a: ItemInput, by: string, at: string, fromClient: boolean, keep?: string): { row: Row } | { error: string } {
  const asin = keep ? '' : str(a.asin).toUpperCase(), fsn = str(a.fsn).toUpperCase(), sku = str(a.sellerSku), ean = str(a.ean), hsn = str(a.hsn);
  const name = str(a.name).replace(/\s+/g, ' '), brand = str(a.brand);
  if (name.length < 3) return { error: 'Enter the product name.' };
  if (!brand) return { error: 'Enter the brand.' };
  if (!keep && !asin && !fsn && !sku) return { error: 'Enter at least one of the ASIN, the FSN or your seller SKU.' };
  if (asin && !/^[A-Z0-9]{10}$/.test(asin)) return { error: 'An ASIN has 10 letters and numbers (for example B0H3QBGP7F).' };
  if (fsn && !/^[A-Z0-9]{16}$/.test(fsn)) return { error: 'A Flipkart FSN has 16 letters and numbers.' };
  if (sku && !/^[\w.\-/ ]{2,60}$/.test(sku)) return { error: 'The seller SKU may have letters, numbers, spaces and - _ . / only.' };
  if (ean && !/^\d{8,14}$/.test(ean)) return { error: 'The EAN / barcode has 8 to 14 digits.' };
  if (hsn && !/^\d{4,8}$/.test(hsn)) return { error: 'The HSN code has 4 to 8 digits.' };
  const mrp = str(a.mrp) === '' ? '' : num(a.mrp), per = str(a.unitsPerBox) === '' ? '' : num(a.unitsPerBox), reorder = str(a.reorder) === '' ? '' : num(a.reorder);
  if (mrp !== '' && !(mrp > 0)) return { error: 'The MRP must be a number above 0.' };
  if (per !== '' && !(Number.isInteger(per) && per >= 1)) return { error: 'Units per box must be a whole number.' };
  if (reorder !== '' && !(Number.isInteger(reorder) && reorder >= 0)) return { error: 'The reorder level must be a whole number.' };
  const taken = new Map<string, string>();
  for (const r of rows) for (const k of ids(r)) taken.set(k, str(r.description) || str(r.item_code));
  for (const [what, v] of [['ASIN', asin], ['FSN', fsn], ['seller SKU', sku.toUpperCase()]] as const) if (v && taken.has(v)) return { error: `That ${what} is already in the product list (${taken.get(v)}).` };
  return { row: { item_code: keep || asin || fsn || sku, fsn, description: name.slice(0, 200), brand: brand.slice(0, 60), uom: 'PCS', reorder_level: reorder, active: 'yes', seller_sku: sku, ean, hsn, mrp, category: str(a.category).slice(0, 60), units_per_box: per, added_by: by, added_at: at, review: fromClient ? 'CLIENT' : '' } };
}
