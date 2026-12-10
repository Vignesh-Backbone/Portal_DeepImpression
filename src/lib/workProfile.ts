/**
 * The work profile on /profile: what someone handles (marketplaces, skills) and how their month is going.
 * Pure, so it can be tested. Nothing here touches the database.
 */
import { istDayKey, istStart } from '@/lib/fun/home';

/** Marketplaces offered as quick picks. People can also type their own. */
export const MARKETPLACES = [
  'Amazon India', 'Amazon UAE', 'Amazon KSA', 'Amazon US', 'Flipkart', 'Noon', 'Myntra', 'Nykaa', 'Meesho',
  'Blinkit', 'Zepto', 'Swiggy Instamart', 'BigBasket', 'JioMart', 'Tata 1mg', 'Own website',
] as const;

/** Skills offered as quick picks. People can also type their own. */
export const WORK_SKILLS = [
  'Account management', 'Ads (PPC)', 'Listings', 'Catalog', 'Account health', 'A+ content', 'Keyword research',
  'Pricing', 'Inventory & FBA', 'Reconciliation', 'Reports', 'Creatives', 'Brand store', 'Quick commerce',
] as const;

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

/** Trim, drop blanks and repeats (ignoring case), keep the first spelling, cap the count. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

const FINISHED = new Set(['DONE', 'VERIFIED', 'CLOSED']);

export interface MonthTask {
  status:   string;
  dueDate:  Date | null;
  doneAt:   Date | null;
  closedAt: Date | null;
}

export interface MonthWork {
  /** Finished this calendar month (India time). */
  done:      number;
  /** Not finished yet, whenever they were made. */
  open:      number;
  /** Open and due before today. */
  overdue:   number;
  /** Of this month's finished tasks that had a due date, the share finished on or before that day. Null when none had one. */
  onTimePct: number | null;
}

/** First day of the India-time month that contains `now`, as a real instant. */
export function istMonthStart(now: Date): Date {
  return istStart(`${istDayKey(now).slice(0, 7)}-01`);
}

/** The person's month in four numbers, from their own tasks. */
export function summariseMonth(tasks: MonthTask[], now: Date): MonthWork {
  const today = istDayKey(now);
  const monthKey = today.slice(0, 7);
  let done = 0, open = 0, overdue = 0, withDue = 0, onTime = 0;

  for (const t of tasks) {
    if (FINISHED.has(t.status)) {
      const at = t.doneAt ?? t.closedAt;
      if (!at || istDayKey(at).slice(0, 7) !== monthKey) continue;
      done++;
      if (t.dueDate) {
        withDue++;
        if (istDayKey(at) <= istDayKey(t.dueDate)) onTime++;
      }
    } else {
      open++;
      if (t.dueDate && istDayKey(t.dueDate) < today) overdue++;
    }
  }

  return { done, open, overdue, onTimePct: withDue ? Math.round((onTime / withDue) * 100) : null };
}

/** "2 yrs 3 mos", "5 mos", "12 days": how long since they joined. Null before the joining date. */
export function tenure(joined: Date, now: Date): string | null {
  const from = istDayKey(joined), to = istDayKey(now);
  if (from > to) return null;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  let months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
  if (months < 1) {
    const days = Math.round((istStart(to).getTime() - istStart(from).getTime()) / 86_400_000);
    return days === 1 ? '1 day' : `${days} days`;
  }
  const years = Math.floor(months / 12);
  months %= 12;
  const y = years ? `${years} ${years === 1 ? 'yr' : 'yrs'}` : '';
  const m = months ? `${months} ${months === 1 ? 'mo' : 'mos'}` : '';
  return [y, m].filter(Boolean).join(' ');
}
