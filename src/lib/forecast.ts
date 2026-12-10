/**
 * Next month's forecast for a brand (Vineeth, 10 Dec 2026): the daily run rate (DRR) now, a general change the KAM
 * expects, and the events coming up: how much sales jump (the DRR spike) and for how many days.
 * Pure maths, tested on its own.
 */
export interface ForecastEvent { name: string; from: string; days: number; spikePct: number; platform?: string | null }
export interface ForecastInput { growthPct: number; events: ForecastEvent[] }
export interface ForecastDay { date: string; units: number; revenue: number; event: string | null }
export interface Forecast {
  month: string; days: number; baseUnits: number; baseRevenue: number; units: number; revenue: number;
  eventUnits: number; eventRevenue: number; byDay: ForecastDay[]; asp: number;
}

const addDays = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const nextMonth = (today: string) => { const t = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + 1); return t.toISOString().slice(0, 7); };
export const daysIn = (month: string) => { const t = new Date(`${month}-01T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + 1); t.setUTCDate(0); return t.getUTCDate(); };

/** Average units and sales a day over the last `window` days that have figures (zero days count: no sales is a fact). */
export function runRate(days: { date: string; units: number; revenue: number }[], window = 30) {
  const use = [...days].sort((a, b) => a.date.localeCompare(b.date)).slice(-window);
  if (!use.length) return { units: 0, revenue: 0, days: 0 };
  return { units: use.reduce((t, d) => t + d.units, 0) / use.length, revenue: use.reduce((t, d) => t + d.revenue, 0) / use.length, days: use.length };
}

/** The forecast for `month`. An event adds spikePct % on top of that day's normal sales; overlapping events add up. */
export function forecastMonth(rate: { units: number; revenue: number }, month: string, input: ForecastInput): Forecast {
  const n = daysIn(month), grow = 1 + (input.growthPct || 0) / 100, asp = rate.units > 0 ? rate.revenue / rate.units : 0;
  const byDay: ForecastDay[] = [];
  let eventUnits = 0, eventRevenue = 0;
  for (let i = 0; i < n; i++) {
    const date = addDays(`${month}-01`, i), baseU = rate.units * grow, baseR = rate.revenue * grow;
    const on = input.events.filter((e) => e.days > 0 && date >= e.from && date < addDays(e.from, e.days));
    const lift = on.reduce((t, e) => t + (e.spikePct || 0) / 100, 0);
    eventUnits += baseU * lift; eventRevenue += baseR * lift;
    byDay.push({ date, units: baseU * (1 + lift), revenue: baseR * (1 + lift), event: on.map((e) => e.name).join(', ') || null });
  }
  const units = byDay.reduce((t, d) => t + d.units, 0), revenue = byDay.reduce((t, d) => t + d.revenue, 0);
  return { month, days: n, baseUnits: rate.units * grow * n, baseRevenue: rate.revenue * grow * n, units, revenue, eventUnits, eventRevenue, byDay, asp };
}

/** Units each product needs for the forecast month, so stock can be planned: its share of the brand's units times the forecast. */
export function skuNeeds(skus: { sku: string; platform: string; product: string; units: number; stock: number | null; inbound?: number }[], f: Forecast) {
  const total = skus.reduce((t, s) => t + s.units, 0);
  if (!total) return [];
  return skus.filter((s) => s.units > 0).map((s) => {
    const need = Math.ceil((s.units / total) * f.units), have = Math.max(0, s.stock ?? 0) + (s.inbound ?? 0);
    return { sku: s.sku, platform: s.platform, product: s.product, need, have, short: Math.max(0, need - have) };
  }).sort((a, b) => b.short - a.short || b.need - a.need);
}
