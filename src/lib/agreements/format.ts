/** Formatting helpers for agreements: Indian rupees, long dates, per-cent wording. */

/** 4000000 → "40,00,000" (Indian grouping). */
export function inr(n: number): string {
  const [whole, frac] = (Math.round(n * 100) / 100).toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return frac === '00' ? grouped : `${grouped}.${frac}`;
}

export const rs = (n: number) => `Rs. ${inr(n)}`;

const ord = (d: number) => {
  if (d % 100 >= 11 && d % 100 <= 13) return `${d}th`;
  return `${d}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th'}`;
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-08-22" → "22nd August 2026". */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${ord(d)} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-12-07" → "07 Dec 2026" (file names). */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

/** 2 → "two per cent (2%)"; 2.5 → "2.5 per cent (2.5%)". */
export function pctWords(p: number): string {
  const w = Number.isInteger(p) && p <= 20 ? WORDS[p] : String(p);
  return `${w} per cent (${p}%)`;
}

/** "a, b and c". */
export function joinAnd(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** Safe for a file name. */
export const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
