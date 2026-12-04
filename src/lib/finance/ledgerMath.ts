/** Dashboard maths over ledger entries. No database here. Dates are "yyyy-MM-dd", money is rupees. */
export interface EntryLike { date: string; direction: string; amount: number; category: string; gst?: number | null }

const round2 = (n: number) => Math.round(n * 100) / 100;
export const monthOf = (day: string) => day.slice(0, 7);

/** The April-March year a date is in, named by the year it starts (Oct 2026 and Feb 2027 are both 2026). */
export const fyOf = (day: string) => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); return m >= 4 ? y : y - 1; };
export const fyLabel = (fy: number) => `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
export const fyMonths = (fy: number) => Array.from({ length: 12 }, (_, i) => { const m = 4 + i; return m <= 12 ? `${fy}-${String(m).padStart(2, '0')}` : `${fy + 1}-${String(m - 12).padStart(2, '0')}`; });

export interface MonthRow { month: string; in: number; out: number; net: number }

/** Money in, money out and the difference for each of the given months (yyyy-MM). */
export function monthlySeries(entries: EntryLike[], months: string[]): MonthRow[] {
  return months.map((month) => {
    const inMonth = entries.filter((e) => monthOf(e.date) === month);
    const inn = round2(inMonth.filter((e) => e.direction === 'IN').reduce((n, e) => n + e.amount, 0));
    const out = round2(inMonth.filter((e) => e.direction === 'OUT').reduce((n, e) => n + e.amount, 0));
    return { month, in: inn, out, net: round2(inn - out) };
  });
}

export function totalsOf(entries: EntryLike[]) {
  const inn = round2(entries.filter((e) => e.direction === 'IN').reduce((n, e) => n + e.amount, 0));
  const out = round2(entries.filter((e) => e.direction === 'OUT').reduce((n, e) => n + e.amount, 0));
  return { in: inn, out, net: round2(inn - out) };
}

/** Totals per category for one direction, biggest first. */
export function categoryTotals(entries: EntryLike[], direction: 'IN' | 'OUT' = 'OUT') {
  const map = new Map<string, number>();
  for (const e of entries) if (e.direction === direction) map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
  return [...map.entries()].map(([category, amount]) => ({ category, amount: round2(amount) })).sort((a, b) => b.amount - a.amount);
}

/** GST paid on expenses (input) and on money received (output), for the CA. Only entries that state their GST count. */
export function gstTotals(entries: EntryLike[]) {
  const sum = (dir: string) => round2(entries.filter((e) => e.direction === dir).reduce((n, e) => n + (e.gst ?? 0), 0));
  return { collected: sum('IN'), paid: sum('OUT'), payable: round2(sum('IN') - sum('OUT')) };
}

/** The last `n` months ending with the month of `today`, oldest first. */
export function lastMonths(today: string, n: number): string[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return Array.from({ length: n }, (_, i) => { const t = y * 12 + (m - 1) - (n - 1 - i); return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; });
}
