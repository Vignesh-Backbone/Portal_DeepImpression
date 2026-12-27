import { addDays } from '../../rows';

// The sums and formats behind the Amazon dashboard a client sees. Pure: no database, no Amazon.

export const RANGE_DAYS = { '7': 7, '30': 30, '90': 90 } as const;
export type RangeKey = keyof typeof RANGE_DAYS;
export interface Range { key: RangeKey; days: number; from: string; to: string; prevFrom: string; prevTo: string }

/** The last N full days ending yesterday on the store's calendar, and the N days before them to compare with. */
export function rangeOf(key: string | null | undefined, today: string): Range {
  const k: RangeKey = key === '7' || key === '90' ? key : '30';
  const days = RANGE_DAYS[k], to = addDays(today, -1), from = addDays(to, -(days - 1)), prevTo = addDays(from, -1);
  return { key: k, days, from, to, prevFrom: addDays(prevTo, -(days - 1)), prevTo };
}

export const CURRENCY: Record<string, string> = { IN: 'INR', AE: 'AED', SA: 'SAR', UK: 'GBP', US: 'USD' };

export function money(n: number | null | undefined, currency: string): string {
  if (n == null || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n);
}
export const count = (n: number | null | undefined, locale = 'en-IN') => (n == null ? '' : Math.round(n).toLocaleString(locale));
export const pct = (n: number | null | undefined, digits = 1) => (n == null || !Number.isFinite(n) ? '' : `${n.toFixed(digits)}%`);
/** a / b as a percentage, or null when there is nothing to divide by. */
export const share = (a: number, b: number): number | null => (b > 0 ? (a / b) * 100 : null);

/** Percent change against the period before; null when that period had nothing (no "up 100%" from zero). */
export function change(now: number, before: number): number | null {
  if (!before || !Number.isFinite(before)) return null;
  return ((now - before) / Math.abs(before)) * 100;
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

type Cell = string | number | boolean | null | undefined;
/** A spreadsheet file. Text that a spreadsheet would run as a formula is made plain. */
export function csv(head: string[], rows: Cell[][]): string {
  const cell = (v: Cell) => {
    if (v == null) return '';
    let s = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export interface Sums { units: number; revenue: number; orderItems: number; sessions: number; pageViews: number }
export const ZERO: Sums = { units: 0, revenue: 0, orderItems: 0, sessions: 0, pageViews: 0 };
export function sumOf(rows: Partial<Sums>[]): Sums {
  const s = { ...ZERO };
  for (const r of rows) { s.units += r.units ?? 0; s.revenue += r.revenue ?? 0; s.orderItems += r.orderItems ?? 0; s.sessions += r.sessions ?? 0; s.pageViews += r.pageViews ?? 0; }
  s.revenue = Math.round(s.revenue * 100) / 100;
  return s;
}

/** Amazon's order statuses, in the client's words. */
export function orderState(status: string | null | undefined): 'Cancelled' | 'Pending' | 'Returned' | 'Shipped' {
  const s = (status ?? '').toLowerCase();
  if (s.includes('cancel')) return 'Cancelled';
  if (s.includes('return')) return 'Returned';
  if (s.includes('pending') || s.includes('unshipped')) return 'Pending';
  return 'Shipped';
}

const REASONS: [RegExp, string][] = [
  [/^und|undeliverable/, 'Could not be delivered'], [/refused|rejected/, 'Customer refused delivery'], [/switcheroo/, 'A different item was sent back'],
  [/unwanted|no longer needed|order(ed)? wrong|accidental|mistake/, 'No longer wanted'], [/defective|not working|does not work/, 'Defective'],
  [/damaged|broken/, 'Arrived damaged'], [/not as described|not as advertised|different from/, 'Not as described'], [/missing|missed|incomplete/, 'Parts or items missing'],
  [/quality/, 'Quality not as expected'], [/expired|expiry/, 'Expired or near expiry'], [/too (small|large|big)|size|fit/, 'Size or fit'],
  [/better price|found better/, 'Found a better price'], [/late|did not arrive|never arrived/, 'Arrived too late'], [/wrong item|not what/, 'Wrong item sent'],
];
/** Amazon's return codes in plain words: UND_UNKNOWN → Could not be delivered; UNWANTED_ITEM → No longer wanted. Unknown codes are only tidied. */
export function plainReason(raw: string | null | undefined): string {
  const s = (raw ?? '').replace(/^(CR|AMZ-PG|PG)-/i, '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  if (!s) return 'Not given';
  if (/refused|rejected/.test(s)) return 'Customer refused delivery';
  return REASONS.find(([re]) => re.test(s))?.[1] ?? s[0].toUpperCase() + s.slice(1);
}

const IN_STATES: Record<string, string> = {
  AP: 'ANDHRA PRADESH', AR: 'ARUNACHAL PRADESH', AS: 'ASSAM', BR: 'BIHAR', CG: 'CHHATTISGARH', CT: 'CHHATTISGARH', CH: 'CHANDIGARH', DL: 'DELHI', 'NEW DELHI': 'DELHI', GA: 'GOA', GJ: 'GUJARAT', HR: 'HARYANA', HP: 'HIMACHAL PRADESH',
  JK: 'JAMMU AND KASHMIR', 'JAMMU & KASHMIR': 'JAMMU AND KASHMIR', JH: 'JHARKHAND', KA: 'KARNATAKA', KL: 'KERALA', MP: 'MADHYA PRADESH', MH: 'MAHARASHTRA', MN: 'MANIPUR', ML: 'MEGHALAYA', MZ: 'MIZORAM', NL: 'NAGALAND',
  OD: 'ODISHA', OR: 'ODISHA', ORISSA: 'ODISHA', PB: 'PUNJAB', PY: 'PUDUCHERRY', PONDICHERRY: 'PUDUCHERRY', RJ: 'RAJASTHAN', SK: 'SIKKIM', TN: 'TAMIL NADU', TAMILNADU: 'TAMIL NADU', TS: 'TELANGANA', TG: 'TELANGANA', TR: 'TRIPURA',
  UP: 'UTTAR PRADESH', UK: 'UTTARAKHAND', UT: 'UTTARAKHAND', UTTARANCHAL: 'UTTARAKHAND', WB: 'WEST BENGAL', LA: 'LADAKH', AN: 'ANDAMAN AND NICOBAR ISLANDS',
};
/** One spelling per Indian state, so "MP" and "MADHYA PRADESH" add up together. Other countries are left as Amazon wrote them. */
export function stateName(raw: string | null | undefined, country: string): string | null {
  const s = (raw ?? '').replace(/\./g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!s) return null;
  return country === 'IN' ? IN_STATES[s] ?? s : s;
}

/** "Non-Amazon" lines are the seller's own stock sent out of Amazon's warehouse (removals, other-channel orders), not customer orders. */
export const isCustomerOrder = (salesChannel: string | null | undefined) => !/^non-amazon$/i.test((salesChannel ?? '').trim());

/** Adds up a list by a key and returns the biggest first. */
export function topBy<T>(rows: T[], key: (r: T) => string | null | undefined, add: (r: T) => { qty: number; value?: number }, limit = 10): { name: string; qty: number; value: number }[] {
  const m = new Map<string, { name: string; qty: number; value: number }>();
  for (const r of rows) {
    const name = key(r) || 'Not given', a = add(r), e = m.get(name) ?? { name, qty: 0, value: 0 };
    e.qty += a.qty; e.value += a.value ?? 0; m.set(name, e);
  }
  return [...m.values()].sort((a, b) => b.qty - a.qty || b.value - a.value).slice(0, limit);
}
