import { z } from 'zod';

const month = z.string().regex(/^\d{4}-\d{2}$/);
const rate = z.number().min(0).max(1);
const name = z.string().trim().min(1, 'Give it a name.').max(120);

export const lineCreate = z.object({
  fy: z.number().int().min(2020).max(2100),
  kind: z.enum(['INCOME', 'EXPENSE']),
  section: z.string().trim().min(1, 'Choose a section.').max(80),
  name,
  kam: z.string().trim().max(60).nullish(),
  gstRate: rate.default(0.18),
  tdsRate: rate.default(0),
  plan: z.record(month, z.number().finite()).optional(),
});

export const lineUpdate = z.object({
  section: z.string().trim().min(1).max(80).optional(),
  name: name.optional(),
  kam: z.string().trim().max(60).nullish(),
  gstRate: rate.optional(),
  tdsRate: rate.optional(),
  aliases: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  plan: z.record(month, z.number().finite().nullable()).optional(),
});

export const mapLedger = z.object({
  ledger: z.string().trim().min(1).max(160),
  lineId: z.string().min(1).nullish(),     // map to this line
  ignore: z.boolean().optional(),          // or leave it out of the P&L (true) / bring it back (false)
});
