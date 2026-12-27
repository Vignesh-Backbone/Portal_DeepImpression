/**
 * The spotlight: the block pinned first on Home. It shows what the team should be looking forward to, nearest
 * first: events and deadlines an Admin adds, the next company holiday, and the monthly plan submission countdown.
 * (The year-end block sits in the same slot; see src/lib/fun/festive.ts.) Plain rules only: no database here.
 *
 * Admin-added items live in FunEntry (key `spot:event`), one row each, the text holding the item as JSON, so the
 * slot needed no database change.
 */
import { istDayKey } from '@/lib/fun/home';

export type SpotKind = 'event' | 'deadline' | 'holiday' | 'plan' | 'sale';

export interface SpotItem {
  id: string;
  kind: SpotKind;
  title: string;
  /** The moment being counted down to. For a whole-day item, the start of that day in India. */
  at: string;
  /** No time of day: the item stays up through its day and counts in days. */
  allDay: boolean;
  note?: string;
  /** A page inside Desk (starts with "/") or an https address. */
  link?: string;
  /** Added by an Admin, so an Admin can remove it. */
  managed?: boolean;
  /** An Admin ticked "also show on client portals": clients see it on their home too. */
  clients?: boolean;
}

export const SPOT_KEY = 'spot:event';
export const SPOT_TITLE_MAX = 80;
export const SPOT_NOTE_MAX = 200;
export const SPOT_MAX_SHOWN = 8;
export const SPOT_MAX_SAVED = 30;
/** A company holiday joins the spotlight this many days ahead. */
export const HOLIDAY_LEAD_DAYS = 14;

/** The start of a yyyy-MM-dd day in India. */
export const istStartOf = (day: string) => new Date(`${day}T00:00:00+05:30`);

/** Only pages inside Desk or https addresses: nothing that could run script. */
export function cleanLink(link: string | null | undefined): string | undefined {
  const l = (link ?? '').trim();
  if (!l) return undefined;
  if (/^\/[^/\\]/.test(l) || l === '/') return l.slice(0, 300);
  return /^https:\/\/[^\s]+$/i.test(l) ? l.slice(0, 300) : undefined;
}

/** What an Admin typed, turned into an item. `date` is yyyy-MM-dd, `time` is HH:mm in India or empty. */
export function buildManaged(input: { title: string; date: string; time?: string | null; kind?: string; note?: string | null; link?: string | null; clients?: boolean | null }): Omit<SpotItem, 'id'> | null {
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, SPOT_TITLE_MAX);
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return null;
  const time = /^\d{2}:\d{2}$/.test(input.time ?? '') ? input.time! : null;
  const at = new Date(`${input.date}T${time ?? '00:00'}:00+05:30`);
  if (Number.isNaN(at.getTime())) return null;
  const note = (input.note ?? '').replace(/\s+/g, ' ').trim().slice(0, SPOT_NOTE_MAX);
  return {
    kind: input.kind === 'deadline' ? 'deadline' : 'event',
    title, at: at.toISOString(), allDay: !time,
    ...(note ? { note } : {}),
    ...(cleanLink(input.link) ? { link: cleanLink(input.link) } : {}),
    managed: true,
    ...(input.clients ? { clients: true } : {}),
  };
}

export function packManaged(item: Omit<SpotItem, 'id'>): string {
  return JSON.stringify({ k: item.kind, t: item.title, a: item.at, d: item.allDay ? 1 : 0, n: item.note, l: item.link, c: item.clients ? 1 : 0 });
}

/** Reads a stored item. Anything unreadable is skipped, never an error on Home. */
export function unpackManaged(id: string, text: string | null | undefined): SpotItem | null {
  try {
    const o = JSON.parse(text ?? '') as { k?: unknown; t?: unknown; a?: unknown; d?: unknown; n?: unknown; l?: unknown; c?: unknown };
    if (typeof o.t !== 'string' || typeof o.a !== 'string' || Number.isNaN(Date.parse(o.a))) return null;
    return {
      id, kind: o.k === 'deadline' ? 'deadline' : 'event', title: o.t.slice(0, SPOT_TITLE_MAX), at: new Date(o.a).toISOString(), allDay: o.d === 1,
      ...(typeof o.n === 'string' && o.n ? { note: o.n.slice(0, SPOT_NOTE_MAX) } : {}),
      ...(cleanLink(typeof o.l === 'string' ? o.l : '') ? { link: cleanLink(o.l as string) } : {}),
      managed: true,
      ...(o.c === 1 ? { clients: true } : {}),
    };
  } catch {
    return null;
  }
}

/** Still worth showing: a timed item until its moment, a whole-day item until the end of its day in India. */
export function isLive(item: Pick<SpotItem, 'at' | 'allDay'>, now: Date): boolean {
  const at = new Date(item.at);
  return item.allDay ? istDayKey(at) >= istDayKey(now) : at.getTime() > now.getTime();
}

/** Sale events first, then nearest first; past ones dropped, capped. */
export function orderSpotlight(items: SpotItem[], now: Date): SpotItem[] {
  return items
    .filter((i) => isLive(i, now))
    // A sale event leads the slot (it takes the year-end card's place); the rest follow, nearest first
    .sort((a, b) => Number(b.kind === 'sale') - Number(a.kind === 'sale') || Date.parse(a.at) - Date.parse(b.at) || a.title.localeCompare(b.title))
    .slice(0, SPOT_MAX_SHOWN);
}

/** Whole days from today to the item's day, in India: 0 = today, 1 = tomorrow. */
export function daysAway(at: string, now: Date): number {
  const day = (d: Date) => Date.parse(`${istDayKey(d)}T00:00:00Z`);
  return Math.round((day(new Date(at)) - day(now)) / 86_400_000);
}

/** "Today", "Tomorrow", "In 5 days". */
export function awayLabel(at: string, now: Date): string {
  const n = daysAway(at, now);
  return n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
}

/** The plan submission item: shown only to someone with plan tasks still open (an Admin: the team's). */
export function planItem(open: number, due: Date, monthName: string, mine: boolean): SpotItem | null {
  if (open <= 0) return null;
  return {
    id: `plan:${due.toISOString().slice(0, 10)}`, kind: 'plan',
    title: `${monthName} plans are due`,
    at: due.toISOString(), allDay: false,
    note: mine
      ? (open === 1 ? 'One of your brands still needs its SKU-wise plan and forecast.' : `${open} of your brands still need their SKU-wise plan and forecast.`)
      : `${open} ${open === 1 ? 'brand is' : 'brands are'} still waiting for a SKU-wise plan and forecast.`,
    link: '/tasks?mine=1',
  };
}

export const GUEST_HOLIDAY_NOTE = 'The Backbone team is off on this day.';

/**
 * What a client may see of the spotlight: the events and deadlines an Admin marked for clients, and company
 * holidays (so they know the team is away). Never the plan countdown or anything else meant for staff. Links into
 * Desk are dropped (a client cannot open them); a holiday's own note may be internal, so it gets a fixed line.
 */
export function guestItems(items: SpotItem[]): SpotItem[] {
  return items
    .filter((i) => i.kind === 'holiday' || ((i.kind === 'event' || i.kind === 'deadline') && i.managed && i.clients))
    .map((i) => {
      const link = i.link && /^https:\/\//i.test(i.link) ? i.link : undefined;
      return {
        id: i.id, kind: i.kind, title: i.title, at: i.at, allDay: i.allDay,
        ...(i.kind === 'holiday' ? { note: GUEST_HOLIDAY_NOTE } : i.note ? { note: i.note } : {}),
        ...(i.kind !== 'holiday' && link ? { link } : {}),
      };
    });
}
