import { z } from 'zod';

// Rules for the richer client profile: health, brand kit, timeline merging and monthly deliverables.
// Pure (no database, no network) so they are easy to test.

// ── Health ────────────────────────────────────────────────────────────────────

export type Health = 'GOOD' | 'WATCH' | 'AT_RISK';
export const HEALTH_LABEL: Record<Health, string> = { GOOD: 'Going well', WATCH: 'Keep an eye', AT_RISK: 'At risk' };
export const isHealth = (v: unknown): v is Health => v === 'GOOD' || v === 'WATCH' || v === 'AT_RISK';

const DAY = 86_400_000;
export const daysSince = (d: Date | string | null | undefined, now: Date = new Date()): number | null => {
  if (!d) return null;
  const t = new Date(d).getTime();
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / DAY);
};

/**
 * A nudge, never a verdict: how long since anyone spoke to the client. Active clients only.
 * Returns null when there is nothing to say.
 */
export function contactNudge(lastContactAt: Date | string | null | undefined, active: boolean, now: Date = new Date()): { level: 'WATCH' | 'AT_RISK'; text: string } | null {
  if (!active) return null;
  const d = daysSince(lastContactAt, now);
  if (d === null) return { level: 'WATCH', text: 'No call or meeting has been logged yet.' };
  if (d >= 45) return { level: 'AT_RISK', text: `Nobody has spoken to them in ${d} days.` };
  if (d >= 21) return { level: 'WATCH', text: `Last spoke to them ${d} days ago.` };
  return null;
}

// ── Notes ─────────────────────────────────────────────────────────────────────

export const NOTE_KINDS = ['NOTE', 'CALL', 'MEETING', 'EMAIL', 'WHATSAPP'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_LABEL: Record<NoteKind, string> = { NOTE: 'Note', CALL: 'Call', MEETING: 'Meeting', EMAIL: 'Email', WHATSAPP: 'WhatsApp' };
/** Everything except a plain note means the client was actually spoken to. */
export const isContact = (kind: string): boolean => kind !== 'NOTE' && (NOTE_KINDS as readonly string[]).includes(kind);

export const noteSchema = z.object({
  kind: z.enum(NOTE_KINDS),
  body: z.string().trim().min(2, 'Write a line or two.').max(2000),
  occurredAt: z.string().optional(), // yyyy-MM-dd; blank = today
});

// ── Brand kit ─────────────────────────────────────────────────────────────────

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Colours look like #1A2B3C');
export const brandKitSchema = z.object({
  colors: z.array(z.object({ name: z.string().trim().max(40).default(''), hex })).max(12).default([]),
  fonts: z.object({ heading: z.string().trim().max(80).default(''), body: z.string().trim().max(80).default('') }).default({ heading: '', body: '' }),
  tone: z.string().trim().max(1500).default(''),
  dos: z.string().trim().max(1500).default(''),
  donts: z.string().trim().max(1500).default(''),
  links: z.array(z.object({ label: z.string().trim().min(1).max(60), url: z.string().trim().regex(/^https?:\/\/\S+$/i, 'Links start with https://') })).max(12).default([]),
});
export type BrandKit = z.infer<typeof brandKitSchema>;
export const EMPTY_KIT: BrandKit = { colors: [], fonts: { heading: '', body: '' }, tone: '', dos: '', donts: '', links: [] };

/** Whatever is stored, as a safe kit (older or hand-edited data never breaks the page). */
export function readKit(raw: unknown): BrandKit {
  const r = brandKitSchema.safeParse(raw ?? {});
  return r.success ? r.data : EMPTY_KIT;
}
export const kitIsEmpty = (k: BrandKit): boolean => !k.colors.length && !k.fonts.heading && !k.fonts.body && !k.tone && !k.dos && !k.donts && !k.links.length;

// ── Timeline ──────────────────────────────────────────────────────────────────

export type TimelineGroup = 'WORK' | 'APPROVAL' | 'REPORT' | 'LOGIN' | 'CONTACT' | 'NOTE' | 'PROJECT' | 'FILE';
export interface TimelineEvent { id: string; at: string; group: TimelineGroup; title: string; detail?: string | null; actor?: string | null; href?: string | null }

/** Newest first, across every source, cut at `limit`; `next` is where the following page starts (or null at the end). */
export function mergeTimeline(lists: TimelineEvent[][], limit: number): { events: TimelineEvent[]; next: string | null } {
  const all = lists.flat().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
  const events = all.slice(0, limit);
  return { events, next: all.length > limit ? events[events.length - 1]?.at ?? null : null };
}

/** "2026-11" for grouping under month headings. */
export const monthOf = (iso: string): string => iso.slice(0, 7);

// ── Monthly deliverables ──────────────────────────────────────────────────────

export const deliverableSchema = z.object({
  label: z.string().trim().min(1, 'Name what is promised.').max(80),
  perMonth: z.number().int().min(1).max(500),
  keywords: z.array(z.string().trim().min(2).max(30)).max(10).default([]),
});

export const parseKeywords = (s: string): string[] => [...new Set(s.split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2))].slice(0, 10);

/** Does a finished task count toward this promise? No keywords means every finished task does. */
export function countsFor(title: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const t = title.toLowerCase();
  return keywords.some((k) => k && t.includes(k.toLowerCase()));
}

export interface ProgressLine { id: string; label: string; perMonth: number; delivered: number; keywords: string[]; pct: number; status: 'DONE' | 'ON_TRACK' | 'BEHIND' }

/**
 * Promised against delivered for one month. "Behind" means fewer done than the share of the month that has passed
 * would suggest (with a day or two of grace); a past month that fell short is "behind", one that met it is "done".
 */
export function progressFor(
  line: { id: string; label: string; perMonth: number; keywords: string[] }, delivered: number, month: string, now: Date = new Date(),
): ProgressLine {
  const pct = line.perMonth > 0 ? Math.min(100, Math.round((delivered / line.perMonth) * 100)) : 0;
  let status: ProgressLine['status'];
  if (delivered >= line.perMonth) status = 'DONE';
  else {
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cur = now.toISOString().slice(0, 7);
    if (month < cur) status = 'BEHIND';
    else if (month > cur) status = 'ON_TRACK';
    else {
      const elapsed = Math.max(0, now.getUTCDate() - 2) / daysInMonth; // two days of grace
      status = delivered < Math.floor(line.perMonth * elapsed) ? 'BEHIND' : 'ON_TRACK';
    }
  }
  return { ...line, delivered, pct, status };
}

export const monthRange = (month: string): { from: Date; to: Date } => {
  const [y, m] = month.split('-').map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
};
export const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
