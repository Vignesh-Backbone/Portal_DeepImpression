import { z } from 'zod';

export const lineInput = z.object({ sku: z.string().trim().max(60).nullish(), asin: z.string().trim().max(20).nullish(), qty: z.number().positive(), price: z.number().positive() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give a date.');
const ref = z.string().trim().max(80);
const money = z.number().min(0).max(1e9);

/** Every change to an order, one action at a time. */
export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('correctPo'), partnerPoNo: ref.min(1), partnerPoDate: day, pricesExGst: z.boolean(), lines: z.array(lineInput).min(1).max(300) }),
  z.object({ action: z.literal('recheck') }),
  z.object({ action: z.literal('brandPo'), no: ref.min(1, 'Give the PO number from Tally.'), date: day }),
  z.object({ action: z.literal('confirm'), lines: z.array(z.object({ sku: z.string(), qty: z.number().int().min(0) })), deliverBy: day.nullish(), note: z.string().trim().max(500).nullish() }),
  z.object({ action: z.literal('delivery'), delivery: z.enum(['BRAND', 'BACKBONE']) }),
  z.object({ action: z.literal('invoice'), no: ref.min(1), date: day, amount: money }),
  z.object({ action: z.literal('eway'), no: ref.min(1), date: day }),
  z.object({ action: z.literal('brandInvoice'), no: ref.min(1), date: day, amount: money }),
  z.object({
    action: z.literal('appointment'), id: z.string().nullish(), ref: ref.nullish(), fc: ref.nullish(), date: day, slot: ref.nullish(), units: z.number().int().min(0),
    vehicle: ref.nullish(), status: z.enum(['BOOKED', 'RESCHEDULED', 'DELIVERED', 'MISSED', 'CANCELLED']), note: z.string().trim().max(500).nullish(),
  }),
  z.object({ action: z.literal('grn'), date: day, no: ref.nullish(), lines: z.array(z.object({ sku: z.string(), grnQty: z.number().int().min(0), damaged: z.number().int().min(0) })) }),
  z.object({ action: z.literal('receipt'), date: day, amount: money.positive('Give the amount received.'), utr: ref.nullish(), note: z.string().trim().max(500).nullish() }),
  z.object({ action: z.literal('approvePayout'), payoutId: z.string() }),
  z.object({ action: z.literal('payoutPaid'), payoutId: z.string(), paidOn: day, utr: ref.min(1, 'Give the UTR of the transfer.') }),
  z.object({ action: z.literal('discrepancy'), kind: z.enum(['PRICE_SUPPORT', 'SHORTAGE', 'DAMAGE', 'DEDUCTION', 'OTHER']), amount: z.number().nullish(), note: z.string().trim().min(1, 'Say what happened.').max(1000), shared: z.boolean() }),
  z.object({ action: z.literal('discrepancyShared'), id: z.string() }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(1, 'Give a reason.').max(500) }),
  z.object({ action: z.literal('notes'), notes: z.string().trim().max(2000) }),
]);
export type Action = z.infer<typeof actionSchema>;
