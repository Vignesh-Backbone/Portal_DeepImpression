/**
 * Sale events: when a platform announces a sale (Great Republic Day Sale, Big Billion Days…), a lead adds it here and
 * it takes the year-end card's place at the top of Home with a countdown. Each brand's KAM marks two things for it:
 * the deals and deal prices are closed, and the event plan is submitted. The leads see every brand's status on the
 * Sale events page. Plain rules only: no database here.
 *
 * Stored in FunEntry so no database change was needed: the event under `sale:event` (text = the event as JSON), and
 * one row per brand and mark under `sale:mark:<event id>`.
 */
import { istDayKey } from '@/lib/fun/home';
import { cleanLink, daysAway, istStartOf, type SpotItem } from '@/lib/spotlight';

export const SALE_KEY = 'sale:event';
export const saleMarkKey = (eventId: string) => `sale:mark:${eventId}`;
export const SALE_TITLE_MAX = 80;
export const SALE_NOTE_MAX = 200;
export const SALE_MAX_SAVED = 20;
/** Shown on Home for this many rows before "and N more". */
export const SALE_HOME_ROWS = 5;

export const SALE_PLATFORMS = ['Amazon', 'Flipkart', 'Myntra', 'Meesho', 'Blinkit', 'Zepto', 'Swiggy Instamart', 'Noon', 'All platforms'] as const;

export interface SaleEvent {
  id: string;
  title: string;
  platform: string;
  /** First and last day of the sale, yyyy-MM-dd in India. */
  start: string;
  end: string;
  /** The day the KAMs' event plans are due. */
  planDue: string;
  /** The day deals and deal prices must be closed. Blank = the plan due day. */
  dealsDue: string;
  note?: string;
  /** Also remind each taking-part brand on its client portal. */
  clients: boolean;
}

export type MarkKind = 'plan' | 'deals' | 'skip';
export interface Mark { at: string; by: string; link?: string }

export interface BrandStatus {
  clientId: string;
  name: string;
  kam: string;
  /** The signed-in person looks after this brand (or is a lead), so they may mark it. */
  canMark: boolean;
  plan: Mark | null;
  deals: Mark | null;
  /** The brand is not taking part in this sale. */
  skip: Mark | null;
}

export type SalePhase = 'upcoming' | 'live' | 'over';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const tidy = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** What a lead typed, turned into an event. Null when a date is missing or the dates are out of order. */
export function buildSale(input: { title: string; platform?: string | null; start: string; end?: string | null; planDue?: string | null; dealsDue?: string | null; note?: string | null; clients?: boolean | null }): Omit<SaleEvent, 'id'> | null {
  const title = tidy(input.title, SALE_TITLE_MAX);
  if (!title || !DAY.test(input.start)) return null;
  const end = DAY.test(input.end ?? '') ? input.end! : input.start;
  if (end < input.start) return null;
  const planDue = DAY.test(input.planDue ?? '') ? input.planDue! : input.start;
  const dealsDue = DAY.test(input.dealsDue ?? '') ? input.dealsDue! : planDue;
  if (planDue > end || dealsDue > end) return null;
  const note = tidy(input.note, SALE_NOTE_MAX);
  return { title, platform: tidy(input.platform, 40) || 'All platforms', start: input.start, end, planDue, dealsDue, ...(note ? { note } : {}), clients: !!input.clients };
}

export const packSale = (e: Omit<SaleEvent, 'id'>) => JSON.stringify({ t: e.title, p: e.platform, s: e.start, e: e.end, pd: e.planDue, dd: e.dealsDue, n: e.note, c: e.clients ? 1 : 0 });

/** Reads a stored event. Anything unreadable is skipped, never an error on Home. */
export function unpackSale(id: string, text: string | null | undefined): SaleEvent | null {
  try {
    const o = JSON.parse(text ?? '') as Record<string, unknown>;
    if (typeof o.t !== 'string' || typeof o.s !== 'string' || !DAY.test(o.s)) return null;
    const built = buildSale({ title: o.t, platform: o.p as string, start: o.s, end: o.e as string, planDue: o.pd as string, dealsDue: o.dd as string, note: o.n as string, clients: o.c === 1 });
    return built ? { id, ...built } : null;
  } catch {
    return null;
  }
}

export const packMark = (clientId: string, kind: MarkKind, link?: string) => JSON.stringify({ c: clientId, k: kind, ...(cleanLink(link) ? { l: cleanLink(link) } : {}) });

export function unpackMark(text: string | null | undefined): { clientId: string; kind: MarkKind; link?: string } | null {
  try {
    const o = JSON.parse(text ?? '') as Record<string, unknown>;
    if (typeof o.c !== 'string' || (o.k !== 'plan' && o.k !== 'deals' && o.k !== 'skip')) return null;
    const link = cleanLink(typeof o.l === 'string' ? o.l : '');
    return { clientId: o.c, kind: o.k, ...(link ? { link } : {}) };
  } catch {
    return null;
  }
}

/** Before its first day, during it, or after its last day (India). */
export function salePhase(e: Pick<SaleEvent, 'start' | 'end'>, now: Date): SalePhase {
  const today = istDayKey(now);
  return today < e.start ? 'upcoming' : today <= e.end ? 'live' : 'over';
}

/** Running or still to come, nearest start first. */
export function openSales(events: SaleEvent[], now: Date): SaleEvent[] {
  return events.filter((e) => salePhase(e, now) !== 'over').sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

/**
 * Does a brand sell on the event's platform? `platforms` are the names on the brand's accounts. A brand with no
 * platforms listed is kept in, so a gap in the brand's set-up can never hide a reminder.
 */
export function onPlatform(eventPlatform: string, platforms: string[]): boolean {
  const want = eventPlatform.trim().toLowerCase();
  if (!want || want.startsWith('all')) return true;
  const have = platforms.map((p) => p.trim().toLowerCase()).filter(Boolean);
  if (have.length === 0) return true;
  const head = want.split(' ')[0];
  return have.some((p) => p.includes(head) || head.includes(p.split(' ')[0]));
}

/** The platform names on a client's accounts ([{ platforms: [{ name }] }]). */
export function platformNames(accounts: unknown): string[] {
  if (!Array.isArray(accounts)) return [];
  return accounts.flatMap((a) => (Array.isArray((a as { platforms?: unknown })?.platforms) ? (a as { platforms: unknown[] }).platforms : []))
    .map((p) => (typeof (p as { name?: unknown })?.name === 'string' ? (p as { name: string }).name : ''))
    .filter(Boolean);
}

export interface SaleCounts { total: number; plan: number; deals: number; skip: number; planOpen: number; dealsOpen: number }

/** Brands taking part, and how many have their plan in and their deals closed. */
export function saleCounts(brands: Pick<BrandStatus, 'plan' | 'deals' | 'skip'>[]): SaleCounts {
  const inPlay = brands.filter((b) => !b.skip);
  const plan = inPlay.filter((b) => b.plan).length;
  const deals = inPlay.filter((b) => b.deals).length;
  return { total: inPlay.length, plan, deals, skip: brands.length - inPlay.length, planOpen: inPlay.length - plan, dealsOpen: inPlay.length - deals };
}

const longDay = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "Due in 3 days", "Due today", "2 days late" for a due day. */
export function dueLabel(day: string, now: Date): string {
  const n = daysAway(istStartOf(day).toISOString(), now);
  return n > 1 ? `due in ${n} days` : n === 1 ? 'due tomorrow' : n === 0 ? 'due today' : n === -1 ? '1 day late' : `${-n} days late`;
}

/** The line under the title: what this person still owes for the sale. `mine` = their own brands, else the team's. */
export function saleNote(e: SaleEvent, c: SaleCounts, mine: boolean, now: Date): string {
  if (c.total === 0) return e.note ?? `${e.platform} sale, ${longDay(e.start)} to ${longDay(e.end)}.`;
  if (c.planOpen === 0 && c.dealsOpen === 0) return mine ? 'All your event plans are submitted and deals closed.' : `All ${c.total} event plans are submitted and deals closed.`;
  const parts: string[] = [];
  if (c.planOpen > 0) parts.push(mine
    ? `${c.planOpen} of your ${c.total} ${c.total === 1 ? 'brand' : 'brands'} still ${c.planOpen === 1 ? 'needs' : 'need'} an event plan (${dueLabel(e.planDue, now)})`
    : `${c.plan} of ${c.total} event plans submitted (${dueLabel(e.planDue, now)})`);
  if (c.dealsOpen > 0) parts.push(mine
    ? `deals and deal prices to close for ${c.dealsOpen} (${dueLabel(e.dealsDue, now)})`
    : `deals closed for ${c.deals} of ${c.total} (${dueLabel(e.dealsDue, now)})`);
  const s = parts.join('; ');
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

/** The event as a spotlight item: counts down to its first day, then to its last. */
export function saleSpotItem(e: SaleEvent, now: Date, note: string, link?: string): SpotItem {
  const live = salePhase(e, now) === 'live';
  return {
    id: `sale:${e.id}`, kind: 'sale',
    title: live ? `${e.title} is live` : e.title,
    at: istStartOf(live ? e.end : e.start).toISOString(), allDay: true,
    note, ...(link ? { link } : {}),
  };
}

/** What a brand reads on its own portal. No counts, no names of other brands. */
export function clientSaleNote(e: SaleEvent, now: Date): string {
  return salePhase(e, now) === 'live'
    ? `The ${e.platform === 'All platforms' ? '' : `${e.platform} `}sale runs until ${longDay(e.end)}. Talk to your Backbone manager about any deal changes.`
    : `Please close your deals and deal prices with your Backbone manager by ${longDay(e.dealsDue)}. The sale runs ${longDay(e.start)} to ${longDay(e.end)}.`;
}
