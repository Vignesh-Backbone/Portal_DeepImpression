/**
 * Team activity heat map: for one India day, what each person did in each hour.
 * Pure rules (no database, no network), so they are easy to test.
 *
 * Signals: portal actions, minutes in meetings (linked Google Calendar), WhatsApp messages sent in client groups,
 * emails sent, laid over the hours the person was clocked in. An hour that is clocked in but has no signal is
 * "quiet": the portal cannot see a sleeping laptop, but a run of quiet hours is the closest sign of one.
 */
export const ACTIVITY_MODULE = 'activity';
const IST_OFFSET_MS = 330 * 60_000;
const HOUR_MS = 3_600_000;

/** Only people an owner put on the list may open the page: being an admin is not enough. */
export const mayOpenActivity = (moduleAccess: unknown): boolean => Array.isArray(moduleAccess) && moduleAccess.includes(ACTIVITY_MODULE);

export interface HourCell { hour: number; clockedMins: number; portal: number; meetingMins: number; whatsapp: number; mail: number }
export interface PersonActivity {
  userId: string; name: string; designation: string | null; avatarUrl: string | null;
  calendarLinked: boolean; whatsappMapped: boolean;
  hours: HourCell[]; // always 24, index = India hour
}
export interface ActivityDay {
  date: string; today: string; nowHour: number | null; // India hour right now when the day is today
  feed: 'ok' | 'off' | 'error'; // WhatsApp and mail counts come from the n8n feed
  people: PersonActivity[];
}

export const emptyHours = (): HourCell[] => Array.from({ length: 24 }, (_, hour) => ({ hour, clockedMins: 0, portal: 0, meetingMins: 0, whatsapp: 0, mail: 0 }));

/** India hour (0-23) of an instant, or null when it falls outside the India day that starts at `dayStartMs`. */
export function hourIn(dayStartMs: number, at: number): number | null {
  const h = Math.floor((at - dayStartMs) / HOUR_MS);
  return h >= 0 && h < 24 ? h : null;
}

/** Minutes of the span `start`-`end` that fall in each hour of the India day starting at `dayStartMs`. */
export function minutesPerHour(dayStartMs: number, start: number, end: number): number[] {
  const out = new Array<number>(24).fill(0);
  const from = Math.max(start, dayStartMs), to = Math.min(end, dayStartMs + 24 * HOUR_MS);
  for (let h = 0; h < 24 && from < to; h++) {
    const a = Math.max(from, dayStartMs + h * HOUR_MS), b = Math.min(to, dayStartMs + (h + 1) * HOUR_MS);
    if (b > a) out[h] = Math.round((b - a) / 60_000);
  }
  return out;
}

/** Adds spans (clock-in sessions, meetings) into one field of the hour cells, never above 60 minutes an hour. */
export function addSpans(hours: HourCell[], field: 'clockedMins' | 'meetingMins', dayStartMs: number, spans: { start: number; end: number }[]) {
  for (const s of spans) minutesPerHour(dayStartMs, s.start, s.end).forEach((m, h) => { hours[h][field] = Math.min(60, hours[h][field] + m); });
}

/** Adds one count per instant (a portal action) into the hour it happened. */
export function addEvents(hours: HourCell[], field: 'portal', dayStartMs: number, instants: number[]) {
  for (const t of instants) { const h = hourIn(dayStartMs, t); if (h !== null) hours[h][field] += 1; }
}

/** Adds the feed's counts, keyed "yyyy-MM-dd HH" in India time, for one day. */
export function addFeedCounts(hours: HourCell[], field: 'whatsapp' | 'mail', date: string, counts: Record<string, number> | undefined) {
  for (const [key, n] of Object.entries(counts ?? {})) {
    if (!key.startsWith(`${date} `)) continue;
    const h = Number(key.slice(11, 13));
    if (Number.isInteger(h) && h >= 0 && h < 24 && Number.isFinite(n)) hours[h][field] += n;
  }
}

/** One number for how busy an hour looked: each action, message and mail is 1, a meeting is 1 per 15 minutes. */
export const score = (c: HourCell) => c.portal + c.whatsapp + c.mail + Math.ceil(c.meetingMins / 15);

/** 0 = nothing, 1-4 = light to heavy. */
export function level(c: HourCell): 0 | 1 | 2 | 3 | 4 {
  const s = score(c);
  return s === 0 ? 0 : s <= 2 ? 1 : s <= 5 ? 2 : s <= 10 ? 3 : 4;
}

/** Clocked in for at least half the hour with nothing to show for it. `nowHour` (today only) is still running, so it is never quiet. */
export const isQuiet = (c: HourCell, nowHour: number | null = null) => c.clockedMins >= 30 && score(c) === 0 && c.hour !== nowHour;

export interface PersonTotals { clockedMins: number; activeHours: number; quietHours: number; longestQuiet: number; portal: number; meetingMins: number; whatsapp: number; mail: number }

export function totals(p: PersonActivity, nowHour: number | null = null): PersonTotals {
  const t: PersonTotals = { clockedMins: 0, activeHours: 0, quietHours: 0, longestQuiet: 0, portal: 0, meetingMins: 0, whatsapp: 0, mail: 0 };
  let run = 0;
  for (const c of p.hours) {
    t.clockedMins += c.clockedMins; t.portal += c.portal; t.meetingMins += c.meetingMins; t.whatsapp += c.whatsapp; t.mail += c.mail;
    if (score(c) > 0) t.activeHours += 1;
    if (isQuiet(c, nowHour)) { t.quietHours += 1; run += 1; t.longestQuiet = Math.max(t.longestQuiet, run); } else run = 0;
  }
  return t;
}

/** The hours worth drawing: 9 to 19 always, stretched to cover anything earlier or later that anyone did. */
export function hourWindow(people: PersonActivity[]): { from: number; to: number } {
  let from = 9, to = 19;
  for (const p of people) for (const c of p.hours) if (c.clockedMins > 0 || score(c) > 0) { from = Math.min(from, c.hour); to = Math.max(to, c.hour); }
  return { from, to };
}

/** People with the most quiet time first, then the least active; people who never clocked in and did nothing go last. */
export function sortPeople(people: PersonActivity[], nowHour: number | null = null): PersonActivity[] {
  const key = (p: PersonActivity) => { const t = totals(p, nowHour); return { seen: t.clockedMins > 0 || t.activeHours > 0 ? 0 : 1, quiet: t.quietHours, active: t.activeHours }; };
  return [...people].sort((a, b) => { const x = key(a), y = key(b); return x.seen - y.seen || y.quiet - x.quiet || x.active - y.active || a.name.localeCompare(b.name); });
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Which portal person a WhatsApp name belongs to: the same full name, else the only person with that first name.
 * Returns null when nobody or more than one person matches, so a count is never given to the wrong person.
 */
export function matchByName<T extends { name: string }>(waName: string, people: T[]): T | null {
  const n = norm(waName);
  if (!n) return null;
  const exact = people.filter((p) => norm(p.name) === n);
  if (exact.length === 1) return exact[0];
  const first = n.split(' ')[0];
  const byFirst = people.filter((p) => norm(p.name).split(' ')[0] === first);
  return byFirst.length === 1 ? byFirst[0] : null;
}

export const fmtMins = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);
export const istNowHour = (now: number) => new Date(now + IST_OFFSET_MS).getUTCHours();
