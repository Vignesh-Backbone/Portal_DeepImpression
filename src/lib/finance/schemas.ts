import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-05').refine((v) => !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()), 'That date does not exist');
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const money = z.number().finite().min(0).max(100_000_000);

export const stageEnum = z.enum(['NEW', 'CONTACTED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']);
export const cycleEnum = z.enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']);
export const subStatusEnum = z.enum(['ACTIVE', 'PAUSED', 'CANCELLED', 'ENDED']);

export const leadCreate = z.object({
  name:         text(120).min(1, 'Enter a name'),
  company:      optText(120),
  phone:        optText(30),
  email:        z.string().trim().email().max(200).optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
  source:       optText(60),
  stage:        stageEnum.default('NEW'),
  valueInr:     money.optional().nullable(),
  nextFollowUp: day.optional().nullable(),
  notes:        optText(2000),
  ownerId:      z.string().max(40).optional().nullable(),
});
// An edit changes only the fields it sends: no defaults here (stage used to fall back to New, and lostReason to empty,
// whenever an edit left them out).
export const leadUpdate = leadCreate.extend({ stage: stageEnum }).partial().extend({ lostReason: optText(300).optional() });

export const activityCreate = z.object({
  kind: z.enum(['NOTE', 'CALL', 'MEETING', 'EMAIL']).default('NOTE'),
  text: text(1000).min(1, 'Write something'),
  /** optionally move the next follow-up date in the same step */
  nextFollowUp: day.optional().nullable(),
});

export const expenseCreate = z.object({
  date:          day,
  amount:        money.refine((n) => n > 0, 'Enter an amount'),
  category:      text(60).min(1, 'Choose a category'),
  vendor:        optText(120),
  note:          optText(500),
  paymentMethod: optText(40),
  gst:           money.optional().nullable(),
});
export const expenseUpdate = expenseCreate.partial();

export const kindEnum = z.enum(['SUBSCRIPTION', 'AUTOPAY', 'EMI', 'RENT', 'INSURANCE', 'OTHER']);

export const ledgerCreate = z.object({
  date:      day,
  direction: z.enum(['IN', 'OUT']),
  amount:    money.refine((n) => n > 0, 'Enter an amount'),
  gst:       money.optional().nullable(),
  category:  text(60).min(1, 'Choose a category'),
  party:     optText(120),
  note:      optText(500),
  method:    optText(40),
});
export const ledgerUpdate = ledgerCreate.partial();

export const subscriptionCreate = z.object({
  name:             text(120).min(1, 'Enter a name'),
  vendor:           optText(120),
  category:         text(60).min(1).default('Software & subscriptions'),
  amount:           money.refine((n) => n > 0, 'Enter an amount'),
  cycle:            cycleEnum,
  nextRenewal:      day,
  status:           subStatusEnum.default('ACTIVE'),
  autoRenew:        z.boolean().default(true),
  remindDaysBefore: z.number().int().min(0).max(90).default(7),
  startedOn:        day.optional().nullable(),
  notes:            optText(1000),
  kind:             kindEnum.default('SUBSCRIPTION'),
  emiTotal:         z.number().int().min(1).max(600).optional().nullable(),
  emiPaid:          z.number().int().min(0).max(600).optional().nullable(),
  paymentMethod:    optText(60),
}).refine((d) => d.kind !== 'EMI' || !!d.emiTotal, { message: 'Enter how many instalments the EMI has in all', path: ['emiTotal'] });
export const subscriptionUpdate = z.object({
  name: text(120).min(1).optional(), vendor: optText(120), category: text(60).min(1).optional(), amount: money.refine((n) => n > 0, 'Enter an amount').optional(),
  cycle: cycleEnum.optional(), nextRenewal: day.optional(), status: subStatusEnum.optional(), autoRenew: z.boolean().optional(),
  remindDaysBefore: z.number().int().min(0).max(90).optional(), startedOn: day.optional().nullable(), notes: optText(1000),
  kind: kindEnum.optional(), emiTotal: z.number().int().min(1).max(600).optional().nullable(), emiPaid: z.number().int().min(0).max(600).optional().nullable(), paymentMethod: optText(60),
});

export const payBody = z.object({ date: day.optional(), amount: money.optional() });
