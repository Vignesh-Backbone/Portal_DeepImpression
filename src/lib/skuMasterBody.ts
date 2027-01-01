import { z } from 'zod';

const n = (max: number) => z.number().min(0).max(max).nullable();
const t = (max: number) => z.string().trim().max(max).nullable();
/** What a save of the price and cost master sends: the month the figures start from, and the rows. */
export const priceBody = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  rows: z.array(z.object({
    brand: z.string().trim().toLowerCase().min(1).max(80), platform: z.string().trim().min(1).max(80), sku: z.string().trim().min(1).max(200),
    code: t(60), product: t(300), mrp: n(1e7), price: n(1e7), gstPct: n(100), feePct: n(100), marginPct: n(100), cogs: n(1e7),
  })).min(1).max(5000),
});
