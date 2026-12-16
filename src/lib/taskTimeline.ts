/**
 * When a task is due if nobody gave it a date (Vineeth, 16 Dec 2026): anything about inventory or ads (AMS) the same
 * day; a case by what the marketplace's reply says; everything else one day. The assignee can change any date, and a
 * date someone asked for is kept. Working days skip Sundays and company holidays. Pure, so it can be tested.
 */
export type Timeline = 'SAME_DAY' | 'ONE_DAY';

/** A task made from 6 pm on is for the next working day: "same day" would already be over. */
export const DAY_ENDS_AT = 18;
const CASE = /\b(case|cases|claim|claims|dispute|disputes|ticket|reimburse\w*)\b/i;
const INVENTORY = /\b(inventory|stock|stocks|overstock|restock\w*|replenish\w*|oos|fba|inward|inbound|shipments?|dispatch\w*|warehouse)\b/i;
const NOT_INVENTORY = /\bstock (images?|photos?|videos?|footage)\b/i;
const ADS = /\b(ams|ppc|acos|tacos|roas|ads?|advertis\w*|campaigns?|sponsored|bids?)\b/i;

export function timelineOf(title: string): Timeline {
  if (CASE.test(title)) return 'ONE_DAY';
  return ADS.test(title) || (INVENTORY.test(title) && !NOT_INVENTORY.test(title)) ? 'SAME_DAY' : 'ONE_DAY';
}

const IST = 5.5 * 3600e3, DAY = 86_400_000;
const keyOf = (d: Date) => new Date(+d + IST).toISOString().slice(0, 10);
const addKey = (k: string, n: number) => new Date(Date.parse(`${k}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isOff = (k: string, holidays: ReadonlySet<string>) => new Date(`${k}T00:00:00Z`).getUTCDay() === 0 || holidays.has(k);
/** 6 pm India time on that day. */
const at6pm = (k: string) => new Date(`${k}T18:00:00+05:30`);

function workingDays(from: string, n: number, holidays: ReadonlySet<string>): string {
  let k = from;
  for (let left = n, guard = 0; left > 0 && guard < 120; guard++) { k = addKey(k, 1); if (!isOff(k, holidays)) left--; }
  return k;
}

export function dueBy(t: Timeline, now: Date, holidays: ReadonlySet<string> = new Set()): Date {
  const today = keyOf(now), hour = new Date(+now + IST).getUTCHours();
  if (t === 'SAME_DAY' && hour < DAY_ENDS_AT && !isOff(today, holidays)) return at6pm(today);
  return at6pm(workingDays(today, 1, holidays));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = `(\\d{1,3}|${Object.keys(WORDS).join('|')})`;
const SPAN = new RegExp(`\\b(?:within|in the next|in another|up to|takes?|allow(?: us)?|wait(?: for)?|in)\\s+(?:the next |another |about |around |up to )?${N}(?:\\s*(?:-|–|to)\\s*${N})?\\s*(business|working|calendar)?[\\s-]*(hours?|hrs?|days?|weeks?)\\b(?!\\s+of\\b)`, 'i');
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*';
const BY = '\\b(?:by|before|until|till)\\s+(?:the\\s+)?(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?';
const BY_DM = new RegExp(`${BY}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`, 'i');
const BY_MD = new RegExp(`${BY}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i');
/** Longer than this is more likely a misread than a follow-up date. */
const MAX_DAYS = 45;

/** The day a case reply gives ("within 6 business days", "by 20 December"), counted from the reply. Null when it gives none. */
export function replyDate(text: string, at: Date, holidays: ReadonlySet<string> = new Set()): Date | null {
  const from = keyOf(at), within = (k: string) => (k > from && k <= addKey(from, MAX_DAYS) ? at6pm(k) : null);
  const s = text.match(SPAN);
  if (s) {
    const n = (v: string) => WORDS[v.toLowerCase()] ?? Number(v), count = n(s[2] ?? s[1]), unit = s[4].toLowerCase();
    if (count > 0) {
      if (unit.startsWith('h')) return within(addKey(from, Math.max(1, Math.ceil(count / 24))));
      if (unit.startsWith('w')) return within(addKey(from, count * 7));
      return within(/business|working/i.test(s[3] ?? '') ? workingDays(from, count, holidays) : addKey(from, count));
    }
  }
  const dm = text.match(BY_DM), md = dm ? null : text.match(BY_MD);
  const d = dm ? Number(dm[1]) : md ? Number(md[2]) : 0, m = dm ? dm[2] : md ? md[1] : '';
  if (d) {
    const month = MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1, year = Number(from.slice(0, 4));
    for (const y of [year, year + 1]) {
      const k = `${y}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`, t = Date.parse(`${k}T00:00:00Z`);
      if (!Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === k && within(k)) return at6pm(k);
    }
  }
  return /\b(?:by|until|till) tomorrow\b/i.test(text) ? at6pm(addKey(from, 1)) : null;
}

/** When a case's task is due: the date in its latest update, else the next working day. */
export const caseDue = (text: string, at: Date, holidays: ReadonlySet<string> = new Set()): Date => replyDate(text, at, holidays) ?? dueBy('ONE_DAY', at, holidays);
