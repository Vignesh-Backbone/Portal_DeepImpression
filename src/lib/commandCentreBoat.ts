/**
 * boAt (Noon UAE, Noon KSA, Amazon UAE) in the Command Centre.
 *
 * boAt has its own engine: it runs every morning on GitHub's servers, reads the team's Noon files from Google Drive and
 * saves two files back to 01_Brands/Boat UAE/Dashboard_Cloud: the full dashboard page and its data. This turns that data
 * into the same day / portal / SKU lines the other brands arrive as, so boAt sits in the same table and alerts.
 */
import type { DeltaRow } from '@/lib/commandCentre';

export const BOAT_DATA_FILE = 'boat_dashboard_payload.json';
export const BOAT_PAGE_FILE = 'Boat_Noon_Dashboard.html';

interface Market {
  data_to?: string; label?: string;
  dsku?: unknown[][];        // date, sku, items, net units, net value, ...
  ads_daily?: unknown[][];   // date, campaign, sku, views, clicks, orders, spend, ad sales, campaign id (single-day ads files only)
  products?: Record<string, { name?: string }>;
  stock?: { rows?: [string, number][] } | null;
}
interface Amazon { daily?: unknown[][] }   // date, shipped revenue, shipped cost, shipped units, returns
export interface BoatPayload { markets?: Record<string, Market>; amazon?: Record<string, Amazon | null> }

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const HEAD = ['date', 'portal', 'sku', 'product', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit', 'stock_units'];

/** `days` is how far back to read: the engine's file holds the whole history, the page needs only its period. */
export function boatDeltas(payload: BoatPayload, runDate: string, stamp: string, days = 28): DeltaRow[] {
  const out: DeltaRow[] = [];
  for (const [mkt, slug] of [['UAE', 'boat-uae'], ['KSA', 'boat-ksa']] as const) {
    const M = payload.markets?.[mkt];
    if (!M?.dsku?.length || !M.data_to) continue;
    const from = new Date(`${M.data_to}T00:00:00Z`); from.setUTCDate(from.getUTCDate() - days);
    const since = from.toISOString().slice(0, 10), portal = `Noon ${mkt}`;
    const lines = new Map<string, { date: string; sku: string; revenue: number; units: number; spend: number; adSales: number }>();
    const line = (date: string, sku: string) => {
      const k = `${date}|${sku}`;
      if (!lines.has(k)) lines.set(k, { date, sku, revenue: 0, units: 0, spend: 0, adSales: 0 });
      return lines.get(k)!;
    };
    for (const r of M.dsku) { const d = String(r[0]); if (d > since) { const l = line(d, String(r[1])); l.units += n(r[3]); l.revenue += n(r[4]); } }
    for (const r of M.ads_daily ?? []) { const d = String(r[0]); if (d > since && r[2]) { const l = line(d, String(r[2])); l.spend += n(r[6]); l.adSales += n(r[7]); } }
    const stock = new Map(M.stock?.rows ?? []);
    const rows: unknown[][] = [HEAD];
    for (const l of lines.values()) rows.push([l.date, portal, l.sku, M.products?.[l.sku]?.name ?? l.sku, l.revenue, l.units, l.units, l.spend, l.adSales, '', stock.get(l.sku) ?? '']);
    if (mkt === 'UAE') {
      const az = payload.amazon?.UAE?.daily ?? [], last = az.reduce((m, r) => (String(r[0]) > m ? String(r[0]) : m), '');
      const azFrom = last ? new Date(`${last}T00:00:00Z`) : null; azFrom?.setUTCDate(azFrom.getUTCDate() - days);
      const azSince = azFrom?.toISOString().slice(0, 10) ?? '';
      for (const r of az) if (String(r[0]) > azSince) rows.push([String(r[0]), 'Amazon.ae', 'All products', 'All products (Amazon shipped sales)', n(r[1]), n(r[3]), n(r[3]), 0, 0, '', '']);
    }
    out.push({ brand: slug, kind: 'sales', runDate, tabs: { DB_SkuDaily: rows }, stamp });
  }
  return out;
}
