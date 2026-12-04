import { randomBytes } from 'crypto';
import { z } from 'zod';

/** The new-joiner checklist: what HR/admin get done for someone in their first days. */

export const SECTIONS = ['Documents', 'Logins', 'First week'] as const;
export type Section = (typeof SECTIONS)[number];

export interface ChecklistItem { id: string; section: Section; label: string; done: boolean; doneAt?: string | null; doneBy?: string | null }

const DEFAULTS: { section: Section; label: string; done?: boolean }[] = [
  { section: 'Documents',  label: 'Offer letter signed and filed' },
  { section: 'Documents',  label: 'ID proof (Aadhaar / PAN) collected' },
  { section: 'Documents',  label: 'Bank details added for salary' },
  { section: 'Documents',  label: 'Emergency contact added' },
  { section: 'Documents',  label: 'Photo for the ID card' },
  { section: 'Logins',     label: 'Portal account', done: true },
  { section: 'Logins',     label: 'Company email' },
  { section: 'Logins',     label: 'Slack invite' },
  { section: 'Logins',     label: 'Google Drive folders shared' },
  { section: 'Logins',     label: 'Logins for the tools they need (Meta, Figma, Canva…)' },
  { section: 'First week', label: 'Welcome call and team intro' },
  { section: 'First week', label: 'Portal walkthrough: clock-in, time off, task board' },
  { section: 'First week', label: 'First task assigned' },
  { section: 'First week', label: 'Week-one check-in' },
];

export const newItemId = () => randomBytes(6).toString('hex');

export function defaultItems(): ChecklistItem[] {
  const now = new Date().toISOString();
  return DEFAULTS.map((d) => ({ id: newItemId(), section: d.section, label: d.label, done: !!d.done, doneAt: d.done ? now : null, doneBy: null }));
}

export function asItems(json: unknown): ChecklistItem[] {
  return Array.isArray(json) ? (json as ChecklistItem[]).filter((i) => i && typeof i.id === 'string' && typeof i.label === 'string') : [];
}

export function progress(items: ChecklistItem[]) {
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, pct: items.length ? Math.round((done / items.length) * 100) : 100 };
}

export const patchSchema = z.union([
  z.object({ op: z.literal('toggle'), itemId: z.string(), done: z.boolean() }),
  z.object({ op: z.literal('add'), section: z.enum(SECTIONS), label: z.string().trim().min(2).max(140) }),
  z.object({ op: z.literal('remove'), itemId: z.string() }),
]);
