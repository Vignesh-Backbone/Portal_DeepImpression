import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');

export const recurringShape = z.object({
  title:            z.string().trim().min(1, 'Give it a title').max(200),
  description:      z.string().max(2000).nullable().optional(),
  clientId:         z.string().min(1, 'Choose a client'),
  projectId:        z.string().nullable().optional(),
  assigneeId:       z.string().nullable().optional(),
  priority:         z.enum(['P0', 'P1', 'P2', 'P3']).default('P2'),
  team:             z.enum(['MARKETING', 'DESIGN', 'DEV', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS']).nullable().optional(),
  estimatedMinutes: z.number().int().min(5, 'At least 5 minutes').max(1440),
  frequency:        z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  weekdays:         z.array(z.number().int().min(0).max(6)).max(7).default([]),
  dayOfMonth:       z.number().int().min(1).max(31).nullable().optional(),
  startDate:        day,
  endDate:          day.nullable().optional(),
  skipIfOpen:       z.boolean().default(true),
  active:           z.boolean().default(true),
});
export type RecurringInput = z.output<typeof recurringShape>;

/** Cross-field rules, applied to the whole template (also after a partial update is merged in). */
export function scheduleProblem(d: Pick<RecurringInput, 'frequency' | 'weekdays' | 'dayOfMonth' | 'startDate' | 'endDate'>): string | null {
  if (d.frequency === 'WEEKLY' && d.weekdays.length === 0) return 'Choose at least one weekday.';
  if (d.frequency === 'MONTHLY' && !d.dayOfMonth) return 'Choose the day of the month.';
  if (d.endDate && d.endDate < d.startDate) return 'The end date is before the start date.';
  return null;
}
