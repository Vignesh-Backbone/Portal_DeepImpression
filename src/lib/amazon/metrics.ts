// Totals and the five ratios the team reads (ACOS, ROAS, CPC, CTR, CVR). Pure, so tested on its own.

export interface Totals { impressions: number; clicks: number; cost: number; sales: number; orders: number; units: number }
export interface Ratios { acos: number | null; roas: number | null; cpc: number | null; ctr: number | null; cvr: number | null }

export const zero = (): Totals => ({ impressions: 0, clicks: 0, cost: 0, sales: 0, orders: 0, units: 0 });

export function add(a: Totals, b: Totals): Totals {
  a.impressions += b.impressions; a.clicks += b.clicks; a.cost += b.cost; a.sales += b.sales; a.orders += b.orders; a.units += b.units;
  return a;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** ACOS and CTR/CVR as percentages (30 = 30%). null when the bottom number is 0. */
export function ratios(t: Totals): Ratios {
  return {
    acos: t.sales > 0 ? r2((t.cost / t.sales) * 100) : null,
    roas: t.cost > 0 ? r2(t.sales / t.cost) : null,
    cpc: t.clicks > 0 ? r2(t.cost / t.clicks) : null,
    ctr: t.impressions > 0 ? r2((t.clicks / t.impressions) * 100) : null,
    cvr: t.clicks > 0 ? r2((t.orders / t.clicks) * 100) : null,
  };
}

export function rounded(t: Totals): Totals {
  return { ...t, cost: r2(t.cost), sales: r2(t.sales) };
}

/** Totals plus ratios, money rounded to 2 places. */
export const withRatios = (t: Totals) => ({ ...rounded(t), ...ratios(t) });

/** % change, null when there is nothing to compare with. */
export function change(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before === 0) return null;
  return r2(((now - before) / Math.abs(before)) * 100);
}
