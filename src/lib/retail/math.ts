/**
 * Retail model (RK World and other retail partners): the maths and the workflow rules. No database, no network.
 *
 * Money, per unit (the "RK World Internal Master" workbook, 18 Dec 2026, and Vineeth's rules of 12 Dec 2026):
 *   partner price incl. GST = selling price x (1 - partner margin)          (what the partner's PO must show)
 *   partner price ex-GST    = incl. / (1 + GST rate)
 *   Backbone commission     = commission % x ex-GST price (or x incl. GST price when the base is INCL)
 *   brand price ex-GST      = partner ex-GST - commission (ex-GST part) - IXD per unit when IXD is charged upfront
 *   brand price incl. GST   = brand ex-GST x (1 + GST rate)                 (Backbone's PO to the brand)
 *
 * Flow: partner PO -> price check against the master (a mismatch holds the PO until a corrected one comes) -> the same
 * SKUs and quantities go to the brand on Backbone's PO -> brand confirms -> appointment, invoice and e-way bill ->
 * brand delivers -> GRN -> partner pays (due GRN + payment days) -> brand is paid within 7 days, exactly in proportion
 * to what the partner paid.
 */

export const PRICE_TOLERANCE = 0.5; // rupees per unit, for rounding on the partner's PO

export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export interface BrandTerms {
  rkMargin: number;
  commissionPct: number;
  commissionBase: string; // EX | INCL
  ixdPerUnit: number;
  ixdUpfront: boolean;
  defaultGst: number;
}

/** The two partners Backbone sells through (Vineeth, 18 Dec 2026). Created in Desk when missing; payment days are editable. */
export const DEFAULT_PARTNERS = [
  { name: 'RK World', channel: 'Amazon', paymentDays: 45 },
  { name: 'Flipkart Minutes', channel: 'Flipkart', paymentDays: 45 },
] as const;
export const CHANNELS = ['Amazon', 'Flipkart', 'Other'] as const;

/** The margin a partner takes on this brand: the brand's own margin for that partner, else the brand's default margin. */
export function marginFor(b: { rkMargin: number; partnerMargins?: unknown }, partnerId?: string | null): number {
  const m = b.partnerMargins && typeof b.partnerMargins === 'object' && partnerId ? (b.partnerMargins as Record<string, unknown>)[partnerId] : undefined;
  return typeof m === 'number' && m >= 0 && m < 1 ? m : b.rkMargin;
}

/** The brand's terms as they apply to one partner's POs. */
export function termsFor<T extends BrandTerms & { partnerMargins?: unknown }>(b: T, partnerId?: string | null): BrandTerms {
  return { rkMargin: marginFor(b, partnerId), commissionPct: b.commissionPct, commissionBase: b.commissionBase, ixdPerUnit: b.ixdPerUnit, ixdUpfront: b.ixdUpfront, defaultGst: b.defaultGst };
}

export interface UnitPrices {
  gstRate: number;
  partnerIncl: number;
  partnerEx: number;
  commission: number;   // Backbone's commission per unit
  ixd: number;          // IXD per unit (taken off the brand price only when upfront)
  brandEx: number;
  brandIncl: number;
  margin: number;       // what Backbone keeps per unit, incl. GST difference: partnerIncl - brandIncl
}

export const gstOf = (product: { gstRate?: number | null }, brand: Pick<BrandTerms, 'defaultGst'>) =>
  product.gstRate != null && Number.isFinite(product.gstRate) ? product.gstRate : brand.defaultGst;

/** Every per-unit price for one product, worked from its selling price. */
export function unitPrices(sellingPrice: number, gstRate: number, t: BrandTerms): UnitPrices {
  const partnerIncl = sellingPrice * (1 - t.rkMargin);
  const partnerEx = partnerIncl / (1 + gstRate);
  const incl = t.commissionBase === 'INCL';
  const commission = (incl ? partnerIncl : partnerEx) * t.commissionPct;
  const commissionEx = incl ? commission / (1 + gstRate) : commission;
  const brandEx = partnerEx - commissionEx - (t.ixdUpfront ? t.ixdPerUnit : 0);
  const brandIncl = brandEx * (1 + gstRate);
  return {
    gstRate, partnerIncl: r2(partnerIncl), partnerEx: r2(partnerEx), commission: r2(commission), ixd: r2(t.ixdPerUnit),
    brandEx: r2(brandEx), brandIncl: r2(brandIncl), margin: r2(partnerIncl - brandIncl),
  };
}

// ── Order lines and the price check ──────────────────────────────────────────

export interface RetailLine {
  productId: string | null; // null = the SKU is not in the master
  sku: string;
  asin: string | null;
  name: string | null;
  qty: number;              // on the partner's PO
  poPrice: number;          // per unit incl. GST as on the partner's PO (converted when the PO shows ex-GST)
  gstRate: number;
  expected: number | null;  // partner price incl. GST from the master
  brandEx: number | null;
  brandIncl: number | null;
  issue: string | null;     // why the line fails the check
  confirmedQty: number | null; // what the brand confirms
  grnQty: number | null;       // what the partner's warehouse accepted
  damaged: number | null;
}

export interface POInputLine { sku?: string | null; asin?: string | null; qty: number; price: number }
export interface MasterProduct { id: string; sku: string; asin: string | null; name: string | null; sellingPrice: number; gstRate: number | null; active: boolean }

const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();

export function findProduct(products: MasterProduct[], l: { sku?: string | null; asin?: string | null }): MasterProduct | null {
  const sku = norm(l.sku), asin = norm(l.asin);
  return (sku && products.find((p) => norm(p.sku) === sku)) || (asin && products.find((p) => norm(p.asin) === asin)) || null;
}

/** Checks every line of a partner PO against the master. A line with an issue holds the whole PO. */
export function checkLines(input: POInputLine[], products: MasterProduct[], terms: BrandTerms, pricesExGst: boolean): RetailLine[] {
  return input.map((l) => {
    const p = findProduct(products, l);
    const base = { sku: (l.sku ?? p?.sku ?? '').trim(), asin: (l.asin ?? p?.asin ?? null) || null, qty: Math.floor(l.qty), confirmedQty: null, grnQty: null, damaged: null };
    if (!p) return { ...base, productId: null, name: null, poPrice: r2(l.price), gstRate: terms.defaultGst, expected: null, brandEx: null, brandIncl: null, issue: 'Not in the master: add the product or correct the SKU/ASIN' };
    const gst = gstOf(p, terms);
    const u = unitPrices(p.sellingPrice, gst, terms);
    const poPrice = r2(pricesExGst ? l.price * (1 + gst) : l.price);
    let issue: string | null = null;
    if (!p.active) issue = 'Product is switched off in the master';
    else if (!(base.qty > 0)) issue = 'Quantity must be above zero';
    else if (Math.abs(poPrice - u.partnerIncl) > PRICE_TOLERANCE) issue = `PO price ${poPrice.toFixed(2)} vs master ${u.partnerIncl.toFixed(2)} (incl. GST)`;
    return { ...base, productId: p.id, sku: p.sku, asin: p.asin, name: p.name, poPrice, gstRate: gst, expected: u.partnerIncl, brandEx: u.brandEx, brandIncl: u.brandIncl, issue };
  });
}

export const issuesIn = (lines: Pick<RetailLine, 'issue'>[]) => lines.filter((l) => l.issue).length;

// ── Money of an order ────────────────────────────────────────────────────────

export interface Receipt { id: string; date: string; amount: number; utr: string | null; note: string | null; byName: string; at: string; ledgerId?: string | null; posted?: boolean }
export interface Payout { id: string; receiptId: string; amount: number; dueOn: string; status: 'PENDING' | 'APPROVED' | 'PAID'; approvedBy?: string | null; approvedAt?: string | null; paidOn?: string | null; utr?: string | null; paidBy?: string | null; ledgerId?: string | null }
export interface Appointment { id: string; ref: string | null; fc: string | null; date: string; slot: string | null; units: number; vehicle: string | null; status: 'BOOKED' | 'RESCHEDULED' | 'DELIVERED' | 'MISSED' | 'CANCELLED'; note: string | null; byName: string }
export interface Discrepancy { id: string; kind: string; amount: number | null; note: string; shared: boolean; sharedAt: string | null; byName: string; at: string }

/** The quantity each money figure is worked on: GRN once recorded, else what the brand confirmed, else the PO. */
const qtyOf = (l: RetailLine) => l.grnQty ?? l.confirmedQty ?? l.qty;

export function orderMoney(lines: RetailLine[], receipts: Pick<Receipt, 'amount'>[], payouts: Pick<Payout, 'amount' | 'status'>[]) {
  const partnerValue = r2(lines.reduce((s, l) => s + qtyOf(l) * l.poPrice, 0));
  const brandValue = r2(lines.reduce((s, l) => s + qtyOf(l) * (l.brandIncl ?? 0), 0));
  const received = r2(receipts.reduce((s, r) => s + r.amount, 0));
  const paidOut = r2(payouts.filter((p) => p.status === 'PAID').reduce((s, p) => s + p.amount, 0));
  const owedToBrand = r2(payouts.filter((p) => p.status !== 'PAID').reduce((s, p) => s + p.amount, 0));
  return {
    partnerValue, brandValue, margin: r2(partnerValue - brandValue), received, outstanding: r2(Math.max(0, partnerValue - received)),
    paidOut, owedToBrand, marginEarned: r2(received - payouts.reduce((s, p) => s + p.amount, 0)),
  };
}

/**
 * The brand's share of one partner payment: exactly in proportion to what was received (Vineeth, 12 Dec 2026).
 * Never more than what is still owed to the brand for the order.
 */
export function payoutFor(amount: number, partnerValue: number, brandValue: number, alreadyOwed: number): number {
  if (!(partnerValue > 0) || !(amount > 0)) return 0;
  const share = amount * (brandValue / partnerValue);
  return r2(Math.max(0, Math.min(share, brandValue - alreadyOwed)));
}

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ── Stages ───────────────────────────────────────────────────────────────────

export const STAGES = ['PRICE_HOLD', 'BRAND_PO', 'BRAND_CONFIRM', 'DISPATCH', 'GRN', 'PAYMENT', 'PAYOUT', 'CLOSED', 'CANCELLED'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  PRICE_HOLD: 'Price mismatch: waiting for corrected PO',
  BRAND_PO: 'Send PO to brand',
  BRAND_CONFIRM: 'Waiting for brand to confirm',
  DISPATCH: 'Appointment, invoice and e-way bill',
  GRN: 'Delivered: waiting for GRN',
  PAYMENT: 'Waiting for partner payment',
  PAYOUT: 'Pay the brand',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

/** Who acts next, in plain words, for the client dashboard. */
export const STAGE_FOR_BRAND: Record<Stage, string> = {
  PRICE_HOLD: 'Being checked by Backbone',
  BRAND_PO: 'PO being prepared',
  BRAND_CONFIRM: 'Please confirm stock and delivery',
  DISPATCH: 'Appointment and documents',
  GRN: 'Delivered, GRN awaited',
  PAYMENT: 'Waiting for the retailer to pay',
  PAYOUT: 'Payment to you is being processed',
  CLOSED: 'Paid',
  CANCELLED: 'Cancelled',
};

export interface StageInput {
  cancelled: boolean; priceIssues: number; brandPoSent: boolean; confirmed: boolean;
  appointments: Pick<Appointment, 'status'>[]; grn: boolean; outstanding: number; payouts: Pick<Payout, 'status'>[];
}

export function stageOf(o: StageInput): Stage {
  if (o.cancelled) return 'CANCELLED';
  if (o.priceIssues > 0) return 'PRICE_HOLD';
  if (!o.brandPoSent) return 'BRAND_PO';
  if (!o.confirmed) return 'BRAND_CONFIRM';
  if (!o.grn) return o.appointments.some((a) => a.status === 'DELIVERED') ? 'GRN' : 'DISPATCH';
  if (o.payouts.some((p) => p.status !== 'PAID')) return 'PAYOUT';
  if (o.outstanding > PRICE_TOLERANCE) return 'PAYMENT';
  return 'CLOSED';
}

/** Turns pasted PO rows ("SKU or ASIN, qty, price" per line; tabs, commas or semicolons) into lines. */
export function parsePasted(text: string): { lines: POInputLine[]; skipped: string[] } {
  const lines: POInputLine[] = [], skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const row = raw.trim();
    if (!row) continue;
    // tabs (pasted from Excel) or semicolons split cells; with commas, anything after the quantity is the price ("1,364.35")
    const sep = row.includes('\t') ? '\t' : row.includes(';') ? ';' : ',';
    const cells = row.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    if (cells.length < 3) { skipped.push(row); continue; }
    const [code, q] = cells;
    const p = sep === ',' ? cells.slice(2).join('') : cells[2];
    const qty = Number(q.replace(/[,\s]/g, '')), price = Number(p.replace(/[₹,\s]|Rs\.?/gi, ''));
    if (!code || !Number.isFinite(qty) || !Number.isFinite(price) || qty <= 0) { skipped.push(row); continue; }
    lines.push(/^B0[A-Z0-9]{8}$/i.test(code) ? { asin: code, qty, price } : { sku: code, qty, price });
  }
  return { lines, skipped };
}
