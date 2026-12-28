// The monthly P&L sheet of one Amazon seller account. Pure: no database.
//
// Each month is worked from Amazon's own payout statements (what Amazon actually paid and charged, by the day it posted
// each amount), then the ad spend Amazon billed outside the payout and the cost of the goods are taken off. Sales by
// order date are shown beside it, because payouts run one to two weeks behind the orders.
import { BUCKETS, CHARGES, INCOME, profitOf, type PayLine, type ProductProfit, type ProfitSummary } from './profit';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The last `n` calendar months ending with the month of `today`, oldest first: ['2026-07', ...]. */
export function monthsBack(today: string, n: number): string[] {
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) { out.unshift(`${y}-${String(m).padStart(2, '0')}`); if (--m === 0) { m = 12; y--; } }
  return out;
}
export const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const lastDayOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

export interface Ordered { sales: number; units: number; days: number }
export interface PnlMonth {
  month: string; pay: ProfitSummary;
  /** Spend in the store's Amazon Ads account for the month, before tax. Null when no ads account is linked in Desk. */
  adSpend: number | null;
  /** The part of that spend Amazon did not take from a payout (billed to a card or by invoice): negative, or 0. */
  adsOutside: number;
  /** Left after Amazon's charges and all advertising, before the cost of the goods. */
  afterAds: number;
  /** Other costs of the month typed in by the brand or its Backbone team, as a negative amount (0 when none). */
  expenses: number;
  /** After the cost of the goods and the other expenses. Null until every unit paid out in the month has a cost. */
  profit: number | null; margin: number | null;
  ordered: Ordered | null;
}
export interface Pnl { months: PnlMonth[]; total: PnlMonth; products: ProductProfit[]; adsLinked: boolean; hasPayouts: boolean }

const monthOf = (month: string, lines: PayLine[], costs: Map<string, number>, adSpend: number | null, ordered: Ordered | null, spent = 0): PnlMonth => {
  const pay = profitOf(lines, costs);
  // ads Amazon took from the payout are already inside the charges; only the rest is added, so no rupee is counted twice
  const adsOutside = adSpend == null ? 0 : -r2(Math.max(0, adSpend - Math.abs(pay.buckets.ads)));
  const expenses = spent > 0 ? -r2(spent) : 0;
  const afterAds = r2(pay.net + adsOutside), profit = pay.profit == null ? null : r2(pay.profit + adsOutside + expenses);
  return { month, pay, adSpend, adsOutside, afterAds, expenses, profit, margin: profit != null && pay.buckets.sales > 0 ? r2((profit / pay.buckets.sales) * 100) : null, ordered };
};

/**
 * `lines` are payout lines by the month Amazon posted them; `adSpend` the ads account's spend by month (null: no ads
 * account linked); `ordered` the sales by order date for the months Desk holds them.
 */
export function pnlOf(months: string[], lines: Map<string, PayLine[]>, costs: Map<string, number>, adSpend: Map<string, number> | null, ordered: Map<string, Ordered>, expenses: Map<string, number> = new Map()): Pnl {
  const rows = months.map((m) => monthOf(m, lines.get(m) ?? [], costs, adSpend ? r2(adSpend.get(m) ?? 0) : null, ordered.get(m) ?? null, expenses.get(m) ?? 0));
  const all = months.flatMap((m) => lines.get(m) ?? []);
  const spend = adSpend ? r2(rows.reduce((s, r) => s + (r.adSpend ?? 0), 0)) : null;
  const sold = rows.filter((r) => r.ordered).map((r) => r.ordered!);
  const total = monthOf('total', all, costs, spend, sold.length ? { sales: r2(sold.reduce((s, o) => s + o.sales, 0)), units: sold.reduce((s, o) => s + o.units, 0), days: sold.reduce((s, o) => s + o.days, 0) } : null);
  // the months' own ads figures add up; a payout in one month can carry another month's ads, so the total is their sum
  total.adsOutside = r2(rows.reduce((s, r) => s + r.adsOutside, 0));
  total.afterAds = r2(total.pay.net + total.adsOutside);
  total.expenses = r2(rows.reduce((s, r) => s + r.expenses, 0));
  total.profit = total.pay.profit == null ? null : r2(total.pay.profit + total.adsOutside + total.expenses);
  total.margin = total.profit != null && total.pay.buckets.sales > 0 ? r2((total.profit / total.pay.buckets.sales) * 100) : null;
  return { months: rows, total, products: total.pay.products, adsLinked: !!adSpend, hasPayouts: all.length > 0 };
}

export interface SheetRow { label: string; about?: string; values: (number | null)[]; total: number | null; kind?: 'strong' | 'note' | 'head'; percent?: boolean; plain?: boolean }

/** The sheet as rows: one value a month, then the total. Used by the page and by the Excel file, so they always agree. */
export function sheetOf(p: Pnl): SheetRow[] {
  const row = (label: string, pick: (m: PnlMonth) => number | null, o: Partial<SheetRow> = {}): SheetRow => ({ label, values: p.months.map(pick), total: pick(p.total), ...o });
  const used = (pick: (m: PnlMonth) => number | null) => [...p.months, p.total].some((m) => (pick(m) ?? 0) !== 0);
  const out: SheetRow[] = [];
  out.push({ label: 'Income', values: [], total: null, kind: 'head' });
  for (const b of INCOME) if (b === 'sales' || used((m) => m.pay.buckets[b])) out.push(row(BUCKETS[b].label, (m) => m.pay.buckets[b], { about: BUCKETS[b].about }));
  out.push(row('Income after refunds', (m) => m.pay.income, { kind: 'strong' }));
  out.push({ label: 'Amazon charges', values: [], total: null, kind: 'head' });
  for (const b of CHARGES) if (used((m) => m.pay.buckets[b])) out.push(row(BUCKETS[b].label, (m) => m.pay.buckets[b], { about: BUCKETS[b].about }));
  out.push(row('Left after Amazon', (m) => m.pay.net, { kind: 'strong', about: 'Income after refunds less Amazon charges' }));
  if (p.adsLinked) {
    out.push(row('Advertising billed outside the payout', (m) => m.adsOutside, { about: 'Ad spend in your Amazon Ads account that Amazon did not take from a payout, before tax' }));
    out.push(row('Left after Amazon and ads', (m) => m.afterAds, { kind: 'strong' }));
  }
  out.push(row('Cost of goods', (m) => (m.pay.unitsWithCost ? -m.pay.costOfGoods : null), { about: 'Units paid out × your cost per unit' }));
  if (used((m) => m.expenses)) out.push(row('Other expenses', (m) => m.expenses, { about: 'Costs of the month that are not on Amazon\'s statements, as entered below' }));
  out.push(row('Profit', (m) => m.profit, { kind: 'strong', about: 'Shown once every unit paid out has a cost' }));
  out.push(row('Profit % of product sales', (m) => m.margin, { percent: true }));
  out.push({ label: 'For reference', values: [], total: null, kind: 'head' });
  out.push(row('Units paid out', (m) => m.pay.unitsSold, { plain: true, kind: 'note' }));
  if (p.adsLinked) out.push(row('Total ad spend (Amazon Ads account)', (m) => m.adSpend, { kind: 'note', about: 'Before tax; part of it may already be inside the charges above' }));
  if (used((m) => m.ordered?.sales ?? null)) {
    out.push(row('Sales by order date', (m) => m.ordered?.sales ?? null, { kind: 'note', about: 'What customers ordered in the month, for the days Desk holds; payouts for these come later' }));
    out.push(row('Units by order date', (m) => m.ordered?.units ?? null, { plain: true, kind: 'note' }));
  }
  out.push(row(BUCKETS.tax.label, (m) => m.pay.tax, { kind: 'note', about: BUCKETS.tax.about }));
  if (used((m) => m.pay.balance)) out.push(row(BUCKETS.balance.label, (m) => m.pay.balance, { kind: 'note', about: BUCKETS.balance.about }));
  out.push(row('Total of the payout lines', (m) => m.pay.paidOut, { kind: 'note', about: 'Left after Amazon plus tax and balances: what Amazon paid for these days' }));
  out.push(row('GST on Amazon fees', (m) => m.pay.gstOnFees, { kind: 'note', about: 'Already inside the charges above; your accountant can claim it' }));
  return out;
}
