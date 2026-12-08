/** WMS rules that need no database, so they can be tested on their own. */
import { z } from 'zod';

export const OUT_KINDS = ['DISPATCH', 'RETURN_TO_CLIENT', 'TRANSFER'] as const;
export const OUT_LABEL: Record<(typeof OUT_KINDS)[number], string> = { DISPATCH: 'Dispatch', RETURN_TO_CLIENT: 'Return to client', TRANSFER: 'Transfer out' };
export const ADJUST_KINDS = ['OPENING', 'DAMAGE', 'ADJUST'] as const;
export const MOVE_LABEL: Record<string, string> = { OPENING: 'Opening stock', GRN: 'GRN (inward)', DISPATCH: 'Dispatch', RETURN_TO_CLIENT: 'Return to client', TRANSFER: 'Transfer out', DAMAGE: 'Marked damaged', ADJUST: 'Stock correction' };

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.');
const text = (max = 200) => z.string().trim().max(max);
const qty = z.number().int('Whole numbers only.').min(0).max(10_000_000);
const id = z.string().min(1).max(60);

export const skuSchema = z.object({
  clientId: id, sku: text(60).min(1, 'Enter the SKU code.'), name: text(200).min(1, 'Enter the product name.'),
  barcode: text(60).default(''), hsn: text(20).default(''), unit: text(20).default('pcs'),
  lowStock: z.number().int().min(0).max(10_000_000).nullable().default(null), active: z.boolean().default(true),
});

export const inwardSchema = z.object({
  clientId: id, invoiceNo: text(60).default(''), invoiceDate: z.union([z.literal(''), iso]).default(''),
  invoiceValue: z.number().min(0).max(1e11).nullable().default(null), supplier: text(120).default(''), transport: text(120).default(''),
  expectedOn: z.union([z.literal(''), iso]).default(''), notes: text(1000).default(''),
  lines: z.array(z.object({ skuId: id, invoiced: qty.min(1, 'Quantity must be at least 1.') })).min(1, 'Add at least one SKU.').max(500),
});

/** The count at the dock: what actually arrived, and how much of it is damaged. */
export const grnSchema = z.object({
  date: iso, notes: text(1000).default(''),
  lines: z.array(z.object({ skuId: id, received: qty, damaged: qty })).min(1).max(500),
}).superRefine((d, ctx) => d.lines.forEach((l, i) => { if (l.damaged > l.received) ctx.addIssue({ code: 'custom', path: ['lines', i, 'damaged'], message: 'Damaged cannot be more than received.' }); }));

export const outwardSchema = z.object({
  clientId: id, kind: z.enum(OUT_KINDS), channel: text(60).default(''), reference: text(120).default(''), transport: text(120).default(''),
  date: iso, notes: text(1000).default(''),
  lines: z.array(z.object({ skuId: id, qty: qty.min(1, 'Quantity must be at least 1.'), from: z.enum(['GOOD', 'DAMAGED']).default('GOOD') })).min(1, 'Add at least one SKU.').max(500),
});

/** OPENING: good/damaged are the counts to add. DAMAGE: `good` units move from good to damaged. ADJUST: signed corrections. */
export const adjustSchema = z.object({
  clientId: id, skuId: id, kind: z.enum(ADJUST_KINDS), date: iso,
  good: z.number().int().min(-10_000_000).max(10_000_000).default(0), damaged: z.number().int().min(-10_000_000).max(10_000_000).default(0),
  note: text(300).default(''),
}).superRefine((d, ctx) => {
  if (d.kind === 'OPENING' && (d.good < 0 || d.damaged < 0)) ctx.addIssue({ code: 'custom', path: ['good'], message: 'Opening stock cannot be negative.' });
  if (d.kind === 'DAMAGE' && d.good <= 0) ctx.addIssue({ code: 'custom', path: ['good'], message: 'Enter how many units are damaged.' });
  if (!d.good && !d.damaged) ctx.addIssue({ code: 'custom', path: ['good'], message: 'Enter a quantity.' });
  if (d.kind === 'ADJUST' && !d.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say why the stock is being corrected.' });
});

export interface Level { good: number; damaged: number }
export interface Delta { skuId: string; good: number; damaged: number }

/** What an adjustment does to stock. */
export function adjustDelta(a: { kind: (typeof ADJUST_KINDS)[number]; good: number; damaged: number }): Level {
  return a.kind === 'DAMAGE' ? { good: -a.good, damaged: a.good } : { good: a.good, damaged: a.damaged };
}

/** What a GRN adds: received units that are not damaged go to good stock. */
export const grnDeltas = (lines: { skuId: string; received: number; damaged: number }[]): Delta[] =>
  sumDeltas(lines.map((l) => ({ skuId: l.skuId, good: l.received - l.damaged, damaged: l.damaged }))).filter((d) => d.good || d.damaged);

export const outDeltas = (lines: { skuId: string; qty: number; from: 'GOOD' | 'DAMAGED' }[]): Delta[] =>
  sumDeltas(lines.map((l) => ({ skuId: l.skuId, good: l.from === 'GOOD' ? -l.qty : 0, damaged: l.from === 'DAMAGED' ? -l.qty : 0 })));

/** One delta per SKU (the same SKU can be on two lines). */
export function sumDeltas(deltas: Delta[]): Delta[] {
  const by = new Map<string, Delta>();
  for (const d of deltas) { const c = by.get(d.skuId) ?? { skuId: d.skuId, good: 0, damaged: 0 }; c.good += d.good; c.damaged += d.damaged; by.set(d.skuId, c); }
  return [...by.values()];
}

/** The first SKU these changes would take below zero, or null when all of them fit the stock on hand. */
export function shortfall(levels: Map<string, Level>, deltas: Delta[]): { skuId: string; kind: 'good' | 'damaged'; have: number; need: number } | null {
  for (const d of deltas) {
    const have = levels.get(d.skuId) ?? { good: 0, damaged: 0 };
    if (have.good + d.good < 0) return { skuId: d.skuId, kind: 'good', have: have.good, need: -d.good };
    if (have.damaged + d.damaged < 0) return { skuId: d.skuId, kind: 'damaged', have: have.damaged, need: -d.damaged };
  }
  return null;
}

/** IN-2612-0007: prefix, year+month, and a running count within the month. */
export const docNumber = (prefix: 'IN' | 'OUT', date: Date, countThisMonth: number) =>
  `${prefix}-${String(date.getUTCFullYear()).slice(2)}${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(countThisMonth + 1).padStart(4, '0')}`;
