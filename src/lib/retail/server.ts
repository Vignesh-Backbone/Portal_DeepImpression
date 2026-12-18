/** Database and Drive side of Retail: numbering, re-working an order after a change, files, and posting money to Finance. */
import { randomUUID } from 'node:crypto';
import type { Prisma, RetailBrand, RetailOrder } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { fyFolder, getStore } from '@/lib/finance/store';
import { saveLedgerEntry } from '@/lib/finance/ledger';
import { safeFileName, sniffFile } from '@/lib/fileSafety';
import { RetailError } from './access';
import {
  DEFAULT_PARTNERS, addDays, checkLines, termsFor, issuesIn, orderMoney, stageOf, type Appointment, type BrandTerms, type Discrepancy, type MasterProduct, type Payout,
  type POInputLine, type Receipt, type RetailLine,
} from './math';

export const termsOf = (b: RetailBrand, partnerId?: string | null): BrandTerms => termsFor(b, partnerId);

/** Makes sure RK World (Amazon) and Flipkart Minutes (Flipkart) exist; never changes ones already there. */
export async function ensurePartners() {
  const have = await prisma.retailPartner.findMany({ select: { name: true } });
  const names = new Set(have.map((p) => p.name.toLowerCase()));
  for (const p of DEFAULT_PARTNERS) if (!names.has(p.name.toLowerCase())) await prisma.retailPartner.create({ data: { ...p } }).catch(() => null);
}

export const arr = <T>(v: Prisma.JsonValue | null | undefined): T[] => (Array.isArray(v) ? (v as unknown as T[]) : []);
export const obj = <T>(v: Prisma.JsonValue | null | undefined): T | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as unknown as T) : null);
export const json = (v: unknown) => v as Prisma.InputJsonValue;
export const newId = () => randomUUID().slice(0, 8);
export const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export interface FileRef { kind: string; fileId: string; name: string; mime: string; size: number; at: string; by: string }
export const FILE_KINDS: Record<string, string> = {
  PARTNER_PO: 'Partner PO', BRAND_PO: 'PO to brand', BRAND_CONFIRMATION: 'Brand confirmation', INVOICE: 'Invoice to partner', EWAY: 'E-way bill',
  BRAND_INVOICE: 'Brand invoice', APPOINTMENT: 'Appointment', GRN: 'GRN', PAYMENT_ADVICE: 'Payment advice', PAYOUT_PROOF: 'Payout proof', OTHER: 'Other',
};

export async function productsOf(brandId: string): Promise<MasterProduct[]> {
  return prisma.retailProduct.findMany({ where: { brandId }, select: { id: true, sku: true, asin: true, name: true, sellingPrice: true, gstRate: true, active: true } });
}

export async function nextOrderNumber(now = new Date()): Promise<string> {
  const ym = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const count = await prisma.retailOrder.count({ where: { createdAt: { gte: from } } });
  for (let i = 1; i <= 20; i++) {
    const number = `RO-${ym}-${String(count + i).padStart(4, '0')}`;
    if (!(await prisma.retailOrder.findUnique({ where: { number }, select: { id: true } }))) return number;
  }
  throw new RetailError('Could not make an order number. Try again.');
}

/** Lines checked against the master as it is today. */
export async function checkAgainstMaster(brand: RetailBrand, input: POInputLine[], pricesExGst: boolean, partnerId: string) {
  return checkLines(input, await productsOf(brand.id), termsOf(brand, partnerId), pricesExGst);
}

/** Everything that follows from the order's data: the stage, the issue count and when the partner must pay. */
export async function derived(o: Pick<RetailOrder, 'lines' | 'cancelledAt' | 'brandPo' | 'confirmation' | 'appointments' | 'grn' | 'receipts' | 'payouts' | 'partnerId'>) {
  const lines = arr<RetailLine>(o.lines), receipts = arr<Receipt>(o.receipts), payouts = arr<Payout>(o.payouts);
  const grn = obj<{ date: string }>(o.grn);
  const money = orderMoney(lines, receipts, payouts);
  const partner = await prisma.retailPartner.findUnique({ where: { id: o.partnerId }, select: { paymentDays: true } });
  const priceIssues = issuesIn(lines);
  return {
    priceIssues,
    paymentDueOn: grn?.date ? addDays(grn.date, partner?.paymentDays ?? 45) : null,
    stage: stageOf({
      cancelled: !!o.cancelledAt, priceIssues, brandPoSent: !!obj(o.brandPo), confirmed: !!obj(o.confirmation),
      appointments: arr<Appointment>(o.appointments), grn: !!grn, outstanding: money.outstanding, payouts,
    }),
  };
}

/** Saves a change to an order and re-works its stage. */
export async function saveOrder(id: string, data: Prisma.RetailOrderUpdateInput) {
  const o = await prisma.retailOrder.update({ where: { id }, data });
  const d = await derived(o);
  if (d.stage !== o.stage || d.priceIssues !== o.priceIssues || d.paymentDueOn !== o.paymentDueOn) return prisma.retailOrder.update({ where: { id }, data: d });
  return o;
}

// ── Files on Drive ───────────────────────────────────────────────────────────

const ALLOWED: Record<string, string[]> = {
  pdf: ['application/pdf'], jpeg: ['image/jpeg'], png: ['image/png'], webp: ['image/webp'],
  zip: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], ole: ['application/vnd.ms-excel'],
};
export const MAX_FILE = 10 * 1024 * 1024;

/** Saves a document to Finance/<year>/Retail/<order number> on Drive. PDF, pictures and Excel only, checked by content. */
export async function saveOrderFile(o: Pick<RetailOrder, 'number' | 'partnerPoDate'>, kind: string, file: File, by: string): Promise<FileRef> {
  if (!FILE_KINDS[kind]) throw new RetailError('Unknown document type.');
  if (file.size > MAX_FILE) throw new RetailError('Files must be under 10 MB.');
  const body = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffFile(body);
  if (!sniffed || !ALLOWED[sniffed]) throw new RetailError('Upload a PDF, a picture or an Excel file.');
  const mime = ALLOWED[sniffed][0];
  const store = getStore();
  const ready = await store.ready();
  if (!ready.ok) throw new RetailError(ready.reason ?? 'Google Drive is not connected for Finance.');
  const name = `${kind}-${safeFileName(file.name)}`;
  const saved = await store.save([fyFolder(o.partnerPoDate), 'Retail', o.number], name, mime, body);
  return { kind, fileId: saved.id, name: saved.name, mime, size: body.length, at: new Date().toISOString(), by };
}

// ── Money into Finance ───────────────────────────────────────────────────────

/**
 * A partner payment, posted when it is recorded (Vineeth, 12 Dec 2026: "once payments received from RK, our margin should
 * be calculated into our cashflow and PnL"):
 *   - Money in & out (cashflow): money in from the partner; the brand's payout goes out when it is paid.
 *   - P&L: a sale to the partner and a purchase from the brand, both on the payment date, so the margin shows that month.
 *     They are captured documents: once a Tally Day Book covers that date, Tally is the record and they are not added
 *     on top (src/lib/finance/pnl/docs.ts).
 */
export async function postReceipt(o: RetailOrder, brand: RetailBrand, r: Receipt, payoutAmount: number, userId: string): Promise<string | null> {
  const lines = arr<RetailLine>(o.lines);
  const value = lines.reduce((s, l) => s + (l.grnQty ?? l.confirmedQty ?? l.qty) * l.poPrice, 0);
  const gstPart = lines.reduce((s, l) => s + (l.grnQty ?? l.confirmedQty ?? l.qty) * (l.poPrice - l.poPrice / (1 + l.gstRate)), 0);
  const gst = value > 0 ? Math.round((r.amount * gstPart) / value * 100) / 100 : null;
  const invoice = obj<{ no: string }>(o.invoice), brandInvoice = obj<{ no: string }>(o.brandInvoice);
  const ref = `retail:${o.id}:${r.id}`;
  await prisma.finDoc.createMany({ data: [
    { kind: 'SALES', date: r.date, party: o.partnerName, amount: r.amount, docNo: invoice?.no ?? null, ref: `${ref}:S`, subject: `Retail ${o.number} · ${o.brandName}`, sender: 'Desk retail' },
    ...(payoutAmount > 0 ? [{ kind: 'PURCHASE', date: r.date, party: brand.legalName || brand.name, amount: payoutAmount, docNo: brandInvoice?.no ?? null, ref: `${ref}:P`, subject: `Retail ${o.number} · brand share`, sender: 'Desk retail' }] : []),
  ] });
  const entry = await saveLedgerEntry({
    date: r.date, direction: 'IN', amount: r.amount, gst, category: 'Retail sales', party: o.partnerName,
    note: `${o.number} · ${o.brandName} · PO ${o.partnerPoNo}${r.utr ? ` · UTR ${r.utr}` : ''}`, method: 'Bank transfer', source: 'INVOICE', refId: o.id, createdById: userId,
  });
  return entry.id;
}

export async function postPayout(o: RetailOrder, brand: RetailBrand, p: Payout, userId: string): Promise<string | null> {
  const entry = await saveLedgerEntry({
    date: p.paidOn ?? istToday(), direction: 'OUT', amount: p.amount, gst: null, category: 'Retail purchases', party: brand.legalName || brand.name,
    note: `${o.number} · payout to ${o.brandName}${p.utr ? ` · UTR ${p.utr}` : ''}`, method: 'Bank transfer', source: 'INVOICE', refId: o.id, createdById: userId,
  });
  return entry.id;
}

export const discrepancies = (o: Pick<RetailOrder, 'discrepancies'>) => arr<Discrepancy>(o.discrepancies);
