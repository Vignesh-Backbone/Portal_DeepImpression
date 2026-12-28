import { z } from 'zod';

export const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date.').refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'That date does not exist.');
export const poFields = z.object({
  /** left out = unchanged on an edit, Flipkart on a new PO */
  platform: z.enum(['BLINKIT', 'FLIPKART', 'FIRSTCLUB'], { message: 'Choose the marketplace.' }).optional(),
  /** days from the GRN to the payment; left out = the marketplace's usual terms */
  paymentDays: z.number().int('Give the payment days as a whole number.').min(1, 'Give the payment days.').max(180).optional(),
  poNo: z.string().trim().min(3, 'Give the PO number.').max(60),
  poDate: isoDay,
  expiryDate: isoDay.nullish(),
  brandName: z.string().trim().min(1, 'Give the brand.').max(80),
  /** The Desk client; left out = found from the brand name, null = none */
  clientId: z.string().trim().min(1).max(40).nullish(),
  location: z.string().trim().max(200).nullish(),
  value: z.number().positive('The PO value must be more than 0.').max(1e10).nullish(),
  units: z.number().positive().max(1e8).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  lines: z.array(z.object({ sku: z.string().trim().max(80), name: z.string().trim().max(200), qty: z.number().min(0), price: z.number().min(0).nullable() })).max(300).optional(),
});
