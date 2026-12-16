/**
 * What to do with each Amazon product today (Vineeth, 16 Dec 2026, after Shiva's BSY India tracker): send stock to FBA,
 * fix an ad, raise a case for stuck units, clear slow stock, fix a listing. Worked out from the morning's
 * "<brand>_stock_<date>.json" (n8n, from Kwick Metrics). No database and no Google Drive here, so it can be tested.
 *
 * Differences from the sheet, on purpose:
 *  - an ad is judged by the stock of the SKU it advertises, so one product never says "scale up" and "stop" together;
 *  - ACoS counts every sale the ad brought (what Amazon's ads console shows), not only sales of the advertised SKU;
 *  - sold a day: the FBA and FBM units of a product are added up before dividing, as they often sell in turns.
 */
import { tabRows, TARGET_ACOS } from '@/lib/commandCentre';

export const FBA_TARGET_DAYS = 20, LOW_DAYS = 7, SLOW_DAYS = 120, START_ADS_DAYS = 30;
const RESERVED_OK_DAYS = 2, MIN_STUCK = 5, MIN_SLOW = 20, MIN_SEND = 5;

export interface StockRow {
  sku: string; asin: string; name: string; active: boolean; fba: boolean; price: number;
  available: number; transfer: number; reserved: number; inbound: number; research: number; fbm: number;
  units: number[]; inStock: number[];   // last 30, 60, 90 and 180 days
}
export interface AdRow { sku: string; spend7: number; sales7: number; spend30: number; sales30: number }
/** `ads` is null when the brand's ads are not connected, or sell Amazon's own (Vendor) stock: nothing is said about them then. */
export interface StockFile { brand: string; runDate: string; marketplace: string; rows: StockRow[]; ads: AdRow[] | null }

export type ActionType = 'send_fba' | 'stop_ads' | 'move_ads' | 'lower_bids' | 'start_ads' | 'fc_stuck' | 'slow_stock' | 'listing';
export type ActionGroup = 'stock' | 'ads' | 'case' | 'slow' | 'listing';
export const GROUP_OF: Record<ActionType, ActionGroup> = { send_fba: 'stock', stop_ads: 'ads', move_ads: 'ads', lower_bids: 'ads', start_ads: 'ads', fc_stuck: 'case', slow_stock: 'slow', listing: 'listing' };
export const ACTION_LABEL: Record<ActionType, string> = { send_fba: 'Send to FBA', stop_ads: 'Stop ads', move_ads: 'Move ads', lower_bids: 'Lower bids', start_ads: 'Start ads', fc_stuck: 'Raise a case', slow_stock: 'Clear slow stock', listing: 'Fix listing' };
export const GROUP_LABEL: Record<ActionGroup, string> = { stock: 'Send stock to FBA', ads: 'Fix the ads', case: 'Raise a case for units stuck at Amazon', slow: 'Clear slow stock', listing: 'Fix listings' };

/** KEEP: sold as usual. SELLOUT: no new stock and no new ads, sell what is left. Unset counts as KEEP. */
export type ProductState = 'KEEP' | 'SELLOUT';
export interface Action { type: ActionType; text: string; units?: number; value?: number }
export interface ProductLine {
  asin: string; name: string; skus: string[]; state: ProductState; stateSet: boolean; price: number;
  fba: number; onTheWay: number; fbm: number; perDay: number; coverNow: number | null; coverAll: number | null;
  spend7: number | null; acos7: number | null; spend30: number | null; acos30: number | null; units30: number; actions: Action[];
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => String(v ?? '').trim();

export function readStockFile(brand: string, runDate: string, json: unknown): StockFile {
  const j = (json ?? {}) as { tabs?: unknown; marketplace?: unknown; ads_connected?: unknown };
  const rows = tabRows(j.tabs, 'Stock_Now').map((r): StockRow => ({
    sku: str(r.sku), asin: str(r.asin) || str(r.sku), name: str(r.product_name) || str(r.sku), active: /^active$/i.test(str(r.status)), fba: /fba|afn/i.test(str(r.fulfillment)), price: num(r.price),
    available: num(r.available), transfer: num(r.fc_transfer), reserved: num(r.reserved), inbound: num(r.inbound_working) + num(r.inbound_shipped) + num(r.inbound_receiving), research: num(r.researching), fbm: num(r.merchant_available),
    units: [num(r.units_30), num(r.units_60), num(r.units_90), num(r.units_180)], inStock: [num(r.days_30), num(r.days_60), num(r.days_90), num(r.days_180)],
  })).filter((r) => r.sku);
  const ads = j.ads_connected === false ? null : tabRows(j.tabs, 'Ads_Products').map((r): AdRow => ({ sku: str(r.sku), spend7: num(r.spend_7), sales7: num(r.sales_7), spend30: num(r.spend_30), sales30: num(r.sales_30) })).filter((r) => r.sku);
  return { brand, runDate, marketplace: str(j.marketplace), rows, ads };
}

/** Units sold on a day the product was in stock: the average of its two best windows (30, 60, 90, 180 days). */
export function soldPerDay(rows: Pick<StockRow, 'units' | 'inStock'>[]): number {
  const sum = (i: number) => rows.reduce((t, r) => t + r.units[i], 0), days = (i: number) => Math.max(0, ...rows.map((r) => r.inStock[i]));
  // under a week in stock says too little: a good first day would read as the normal rate
  const rates = [0, 1, 2, 3].filter((i) => days(i) >= 7).map((i) => sum(i) / days(i)).sort((a, b) => b - a);
  if (!rates.length) return sum(0) / 30;
  return rates.length === 1 ? rates[0] : (rates[0] + rates[1]) / 2;
}

const acos = (spend: number, sales: number) => (spend > 0 ? (sales > 0 ? spend / sales : 9.99) : null);
const pc = (v: number) => `${Math.round(v * 100)}%`;
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const days = (v: number) => `${Math.round(v)} day${Math.round(v) === 1 ? '' : 's'}`;

/** Units in Amazon's "reserved" beyond two days of sales, for a whole product: being moved or checked, not on sale. */
const heldUp = (rows: StockRow[], perDay: number) => Math.max(0, Math.floor(rows.reduce((t, r) => t + r.reserved, 0) - RESERVED_OK_DAYS * perDay));

const byAsin = (rows: StockRow[]) => { const m = new Map<string, StockRow[]>(); for (const r of rows) m.set(r.asin, [...(m.get(r.asin) ?? []), r]); return m; };

/**
 * Every product worth a line, the ones with something to do first. `earlier` is the file from about a week before:
 * units count as stuck only when they were held up then as well.
 */
export function productLines(file: StockFile, states: Map<string, ProductState> = new Map(), earlier: StockFile | null = null): ProductLine[] {
  const ads = file.ads && new Map(file.ads.map((a) => [a.sku, a])), before = earlier ? byAsin(earlier.rows) : null, out: ProductLine[] = [];
  for (const [asin, rows] of byAsin(file.rows)) {
    const set = states.get(asin), state = set ?? 'KEEP', perDay = soldPerDay(rows), sum = (f: (r: StockRow) => number) => rows.reduce((t, r) => t + f(r), 0);
    const price = Math.max(...rows.filter((r) => r.active).map((r) => r.price), 0) || Math.max(...rows.map((r) => r.price), 0);
    const fba = sum((r) => r.available), fbm = sum((r) => r.fbm), onTheWay = sum((r) => r.transfer + r.reserved + r.inbound), now = fba + fbm, all = now + onTheWay;
    const ad = (f: (a: AdRow) => number) => (ads ? rows.reduce((t, r) => t + (ads.has(r.sku) ? f(ads.get(r.sku)!) : 0), 0) : null);
    const spend7 = ad((a) => a.spend7), sales7 = ad((a) => a.sales7), spend30 = ad((a) => a.spend30), sales30 = ad((a) => a.sales30);
    if (!all && !sum((r) => r.units[2]) && !spend30 && !(set === 'KEEP')) continue;   // an old listing with nothing on it
    const coverNow = perDay > 0 ? now / perDay : null, coverAll = perDay > 0 ? all / perDay : null, acos7 = spend7 == null ? null : acos(spend7, sales7!), actions: Action[] = [];

    const hasFba = rows.some((r) => r.fba);
    if (state === 'KEEP' && hasFba && perDay > 0) {
      const need = Math.ceil(FBA_TARGET_DAYS * perDay) - fba - onTheWay;
      if (need >= MIN_SEND) {
        const own = Math.min(need, fbm);
        actions.push({ type: 'send_fba', units: need, value: need * price, text: `Send ${n0(need)} units to FBA for ${FBA_TARGET_DAYS} days of stock. FBA has ${n0(fba)} on sale and ${n0(onTheWay)} on the way or held by Amazon, and sells ${perDay.toFixed(1)} a day.${own ? ` ${own === need ? 'All' : n0(own)} can come from our own warehouse.` : ''}` });
      }
    }
    if (ads) {
      const running = rows.filter((r) => (ads.get(r.sku)?.spend7 ?? 0) > 0);
      if (running.length && (now === 0 || (coverNow != null && coverNow < LOW_DAYS))) {
        actions.push({ type: 'stop_ads', text: `Pause the ads: ${now ? `only ${days(coverNow!)} of stock on sale` : 'nothing on sale'}${onTheWay ? `, ${n0(onTheWay)} units on the way or held by Amazon` : ''}. Spent ${n0(spend7!)} in 7 days.` });
      } else {
        const empty = running.filter((r) => r.available + r.fbm <= 0), other = rows.filter((r) => r.active && r.available + r.fbm > 0);
        if (empty.length && other.length) {
          // the product may already be advertised on the SKU that has stock: then only the empty one is stopped
          const already = other.some((r) => running.includes(r));
          actions.push({ type: 'move_ads', text: `${empty.map((r) => r.sku).join(', ')} is advertised but has no stock. ${already ? `Pause it; ${other[0].sku} has stock and is already advertised.` : `Advertise ${other[0].sku} instead, which has ${n0(other[0].available + other[0].fbm)} units.`}` });
        }
        if (acos7 != null && acos7 > TARGET_ACOS && spend7! >= (sales7! > 0 ? price / 2 : price)) {
          actions.push({ type: 'lower_bids', text: sales7! > 0 ? `Lower the bids: ACoS ${pc(acos7)} in 7 days against ${pc(TARGET_ACOS)}. Spent ${n0(spend7!)} for ${n0(sales7!)} of sales.` : `Cut the bids: ${n0(spend7!)} spent in 7 days with no sales from ads.` });
        }
      }
      if (state === 'KEEP' && !spend30 && now >= MIN_SLOW && coverNow != null && coverNow >= START_ADS_DAYS && rows.some((r) => r.active && r.available + r.fbm > 0)) {
        actions.push({ type: 'start_ads', text: `Start ads: ${n0(now)} units on sale (${days(coverNow)}) and no ads in 30 days.` });
      }
    }
    const was = before?.get(asin), stuck = was ? Math.min(heldUp(rows, perDay), heldUp(was, perDay)) : 0;
    if (stuck >= MIN_STUCK) actions.push({ type: 'fc_stuck', units: stuck, value: stuck * price, text: `Raise a case: about ${n0(stuck)} units have been held in FBA processing since at least ${earlier!.runDate}.` });
    const slow = Math.floor(all - SLOW_DAYS * perDay);
    if (slow >= MIN_SLOW) actions.push({ type: 'slow_stock', units: slow, value: slow * price, text: `${n0(slow)} units are beyond ${SLOW_DAYS} days of sales${coverAll != null ? ` (${days(coverAll)} of stock)` : ' (no sales)'}. Do not buy more; push them with a coupon, a deal or a bundle.` });
    const idle = rows.filter((r) => !r.active && (r.available > 0 || r.fbm > 0));
    if (idle.length) actions.push({ type: 'listing', text: `${idle.map((r) => r.sku).join(', ')} is inactive with ${n0(idle.reduce((t, r) => t + r.available + r.fbm, 0))} units in stock. Make the listing live.` });
    else if (set === 'KEEP' && !rows.some((r) => r.active) && !all) actions.push({ type: 'listing', text: 'Marked to keep, but no listing is live and there is no stock. Fix the listing and plan stock, or mark it as selling out.' });

    out.push({ asin, name: rows.find((r) => r.active)?.name ?? rows[0].name, skus: rows.map((r) => r.sku), state, stateSet: set != null, price, fba, onTheWay, fbm, perDay, coverNow, coverAll, spend7, acos7, spend30, acos30: spend30 == null ? null : acos(spend30, sales30!), units30: sum((r) => r.units[0]), actions });
  }
  return out.sort((a, b) => Number(!a.actions.length) - Number(!b.actions.length) || b.perDay * b.price - a.perDay * a.price);
}

// ── one task per brand and kind of work ──────────────────────────────────────────────────────────────────────────────

export interface TaskItem { asin: string; text: string }
const VALUE_FIRST: ActionType[] = ['stop_ads', 'move_ads', 'lower_bids', 'start_ads'];

/** Long Amazon titles keep their start and their end, where the pack size usually is. */
export const shortName = (name: string) => (name.length <= 80 ? name : `${name.slice(0, 42).trim()} … ${name.slice(-32).trim()}`);

/** What a task should list today, the biggest money first. */
export function taskItems(lines: ProductLine[], group: ActionGroup): TaskItem[] {
  return lines.flatMap((l) => l.actions.filter((a) => GROUP_OF[a.type] === group).map((a) => ({ l, a })))
    .sort((x, y) => VALUE_FIRST.indexOf(x.a.type) - VALUE_FIRST.indexOf(y.a.type) || (y.a.value ?? y.l.spend7 ?? 0) - (x.a.value ?? x.l.spend7 ?? 0))
    .map(({ l, a }) => ({ asin: l.asin, text: `${shortName(l.name)} (${l.asin}): ${a.text}` }));
}

export const taskDescription = (group: ActionGroup, items: TaskItem[], runDate: string) =>
  [`${GROUP_LABEL[group]}. ${items.length} item${items.length === 1 ? '' : 's'}, from the figures of ${runDate}.`, ...items.map((i, n) => `${n + 1}. ${i.text}`), 'Desk updates this list every morning and marks the task Done when nothing is left on it. All products: My Brands → the brand → Product actions.'].join('\n\n');

export const REDO_DAYS = 3;
/**
 * What to do with a brand's task for one kind of work. `last` is the newest task made for it.
 * A task someone finished is left alone for 3 days, so the work has time to show in the figures.
 */
export function taskStep(items: number, last: { open: boolean; finishedAt: Date | null; byDesk: boolean } | null, now: Date): 'create' | 'update' | 'finish' | 'none' {
  if (last?.open) return items ? 'update' : 'finish';
  if (!items) return 'none';
  if (last && !last.byDesk && last.finishedAt && +now - +last.finishedAt < REDO_DAYS * 86_400_000) return 'none';
  return 'create';
}
