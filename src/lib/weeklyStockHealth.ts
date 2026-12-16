/**
 * The Monday inventory health (asked for by Vineeth, 16 Dec 2026): every Monday each brand's stock is read and its KAM gets
 * one task to act on: what is out of stock, what has under 20 days of cover (and how much to send), and what is sitting
 * unsold. A brand with no stock figure still gets a task, to get the stock file in. No database here, so it can be tested.
 */
import { LOW_COVER_DAYS, SLOW_COVER_DAYS, type StockLine, type StockView } from '@/lib/kamHome';

const LIST_MAX = 25;
const n = (x: number) => Math.round(x).toLocaleString('en-IN');
const days = (x: number | null) => (x == null ? 'no sales' : `${Math.floor(x)} days`);
const where = (l: StockLine) => `${l.product.slice(0, 70) || l.sku} (${l.platform}, ${l.sku})`;

function section(head: string, lines: StockLine[], line: (l: StockLine) => string): string[] {
  if (!lines.length) return [];
  const shown = lines.slice(0, LIST_MAX).map((l) => `• ${line(l)}`);
  if (lines.length > LIST_MAX) shown.push(`• …and ${lines.length - LIST_MAX} more: see Stock health on My Brands.`);
  return [`${head} (${lines.length})`, ...shown, ''];
}

export interface WeeklyHealth { title: string; description: string; urgent: boolean; counts: { out: number; low: number; slow: number; healthy: number; tracked: number } }

/** The task for one brand's week. `weekOf` is the Monday, YYYY-MM-DD. */
export function weeklyHealth(brandName: string, st: StockView, weekOf: string): WeeklyHealth {
  const title = `${brandName}: inventory health, week of ${weekOf}`;
  const counts = { out: st.out, low: st.low, slow: st.slow, healthy: st.healthy, tracked: st.tracked };
  if (!st.tracked) {
    return { title, counts, urgent: false, description: [
      `Desk has no stock figure for ${brandName} this week, so its inventory health cannot be worked out.`,
      '',
      'What to do: get the stock report for each platform into the brand folder (or ask Ops to), then check Stock health on My Brands. Mark this task Done once the stock shows.',
    ].join('\n') };
  }
  const out = st.lines.filter((l) => l.state === 'out' && l.perDay > 0), low = st.lines.filter((l) => l.state === 'low');
  const slow = st.lines.filter((l) => l.state === 'slow' && l.stock > 0).sort((a, b) => b.stock - a.stock);
  const description = [
    `Stock as read on ${weekOf}. Healthy is ${LOW_COVER_DAYS} days of cover or more, counting stock on the way (in transit, booked appointments, open POs entered on My Brands).`,
    `Tracked ${st.tracked} products: ${st.out} out of stock, ${st.low} under ${LOW_COVER_DAYS} days, ${st.slow} slow (over ${SLOW_COVER_DAYS} days or not selling), ${st.healthy} healthy.`,
    '',
    ...section('OUT OF STOCK, still selling: send stock or raise the PO today', out, (l) => `${where(l)}: sold ${l.perDay.toFixed(1)} a day${l.reorder ? `, send ${n(l.reorder)}` : ''}`),
    ...section(`UNDER ${LOW_COVER_DAYS} DAYS: plan the replenishment this week`, low, (l) => `${where(l)}: ${n(l.stock)} in stock${l.inbound ? ` + ${n(l.inbound)} on the way` : ''}, ${days(l.coverAll)} left, send ${n(l.reorder)}`),
    ...section('SLOW: stock not moving, plan offers, ads or a return', slow, (l) => `${where(l)}: ${n(l.stock)} in stock, ${l.coverAll == null ? 'no sales in the period' : `${days(l.coverAll)} of cover`}`),
    out.length + low.length + slow.length ? 'What to do: act on each list above, enter shipments and POs on My Brands so the cover counts them, and write in a comment what you did. Mark Done when every line is handled.' : 'Every tracked product is healthy this week. Check nothing is missing from the list, then mark Done.',
  ].join('\n').trim();
  return { title, description, counts, urgent: out.length > 0 || low.length > 0 };
}

/** The Monday of the week `day` (YYYY-MM-DD) falls in. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`), back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}
