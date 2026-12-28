import { addDays, windows } from '../../rows';
import type { SpKind } from '../config';

// Which Amazon reports Desk asks for, for a seller account and for a vendor account, and for which days.
// Nothing here talks to Amazon or the database: it only plans.

export type SpecKey =
  | 'sales_traffic' | 'sales_days' | 'orders' | 'fba_stock' | 'listings' | 'fba_returns' | 'mfn_returns' | 'settlement_scan' | 'settlement'
  | 'reimbursements' | 'stock_ledger' | 'vendor_sales' | 'vendor_traffic' | 'vendor_inventory';

export interface SpSpec {
  key: SpecKey;
  kind: SpKind;
  /** Amazon's report type; null for the two settlement steps, which list and download reports Amazon makes by itself. */
  reportType: string | null;
  /** A second report type to try when Amazon cannot build the first (FATAL). Same columns. */
  altReportType?: string;
  format: 'json' | 'tsv';
  /** Extra options Amazon wants for this report; `alt` is the second try (vendor: the sourcing view). */
  options?: (alt: boolean) => Record<string, string>;
}

const vendorOptions = (alt: boolean) => ({ reportPeriod: 'DAY', distributorView: alt ? 'SOURCING' : 'MANUFACTURING', sellingProgram: 'RETAIL' });

export const SP_SPECS: SpSpec[] = [
  { key: 'sales_traffic', kind: 'seller', reportType: 'GET_SALES_AND_TRAFFIC_REPORT', format: 'json', options: () => ({ dateGranularity: 'DAY', asinGranularity: 'CHILD' }) },
  { key: 'sales_days', kind: 'seller', reportType: 'GET_SALES_AND_TRAFFIC_REPORT', format: 'json', options: () => ({ dateGranularity: 'DAY', asinGranularity: 'PARENT' }) },
  { key: 'orders', kind: 'seller', reportType: 'GET_FLAT_FILE_ALL_ORDERS_DATA_BY_LAST_UPDATE_GENERAL', format: 'tsv' },
  { key: 'fba_stock', kind: 'seller', reportType: 'GET_FBA_MYI_UNSUPPRESSED_INVENTORY_DATA', altReportType: 'GET_FBA_MYI_ALL_INVENTORY_DATA', format: 'tsv' },
  { key: 'listings', kind: 'seller', reportType: 'GET_MERCHANT_LISTINGS_ALL_DATA', format: 'tsv' },
  { key: 'fba_returns', kind: 'seller', reportType: 'GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA', format: 'tsv' },
  { key: 'mfn_returns', kind: 'seller', reportType: 'GET_FLAT_FILE_RETURNS_DATA_BY_RETURN_DATE', format: 'tsv' },
  { key: 'settlement_scan', kind: 'seller', reportType: null, format: 'tsv' },
  { key: 'settlement', kind: 'seller', reportType: null, format: 'tsv' },
  { key: 'reimbursements', kind: 'seller', reportType: 'GET_FBA_REIMBURSEMENTS_DATA', format: 'tsv' },
  // day by day for the whole country; Desk adds a month up per product and keeps only what was lost, found, damaged or disposed of
  { key: 'stock_ledger', kind: 'seller', reportType: 'GET_LEDGER_SUMMARY_VIEW_DATA', format: 'tsv', options: () => ({ aggregateByLocation: 'COUNTRY', aggregatedByTimePeriod: 'DAILY' }) },
  { key: 'vendor_sales', kind: 'vendor', reportType: 'GET_VENDOR_SALES_REPORT', format: 'json', options: vendorOptions },
  { key: 'vendor_traffic', kind: 'vendor', reportType: 'GET_VENDOR_TRAFFIC_REPORT', format: 'json', options: () => ({ reportPeriod: 'DAY' }) },
  { key: 'vendor_inventory', kind: 'vendor', reportType: 'GET_VENDOR_INVENTORY_REPORT', format: 'json', options: vendorOptions },
];
export const SP_SPEC_BY_KEY = new Map(SP_SPECS.map((s) => [s.key as string, s]));
export const SETTLEMENT_REPORT_TYPE = 'GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2';

/** The store's own clock: Amazon's days and the hour-of-day heatmap follow it. */
export const STORE_TIMEZONE: Record<string, string> = {
  IN: 'Asia/Kolkata', AE: 'Asia/Dubai', SA: 'Asia/Riyadh', UK: 'Europe/London', US: 'America/Los_Angeles',
};
export const timezoneFor = (country: string) => STORE_TIMEZONE[country] ?? 'UTC';

export const SALES_REPULL_DAYS = 3;   // Amazon keeps correcting sales and traffic for about 72 hours
export const ORDERS_REPULL_DAYS = 3;
export const RETURNS_REPULL_DAYS = 7;
export const VENDOR_REPULL_DAYS = 7;  // vendor numbers arrive up to 3 days late
export const BACKFILL_DAYS = 30;      // sales by product needs one report per day, so the first history is a month
export const RETURNS_BACKFILL_DAYS = 60;
export const VENDOR_BACKFILL_DAYS = 56;
export const VENDOR_WINDOW_DAYS = 14; // Amazon's limit for day-by-day vendor reports
export const SETTLEMENT_SCAN_DAYS = 85;  // Amazon refuses to list reports made more than 90 days ago
export const VENDOR_LAG_DAYS = 3;        // Amazon cannot build a vendor report for the most recent days (it answers FATAL)
export const REIMBURSEMENT_DAYS = 90;    // one small report a day, so an account connected earlier gets its history too
export const KEEP_DAYS = 400;         // 13 months
export const KEEP_STOCK_DAYS = 120;

export interface JobPlan { specKey: SpecKey; startDate: string; endDate: string }

const eachDay = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

/**
 * What to ask for. `dataDay` is yesterday on the store's calendar; `days` is how far back the day-by-day reports go
 * (3 every morning, 30 the first time). Snapshots (stock, catalogue) are dated today.
 */
export function planJobs(kind: SpKind, dataDay: string, mode: 'daily' | 'backfill'): JobPlan[] {
  const today = addDays(dataDay, 1);
  const back = (n: number) => addDays(dataDay, -(n - 1));
  if (kind === 'vendor') {
    const to = addDays(dataDay, -VENDOR_LAG_DAYS);
    const from = addDays(to, -((mode === 'backfill' ? VENDOR_BACKFILL_DAYS : VENDOR_REPULL_DAYS) - 1));
    return (['vendor_sales', 'vendor_traffic', 'vendor_inventory'] as const)
      .flatMap((specKey) => windows(from, to, VENDOR_WINDOW_DAYS).map((w) => ({ specKey, ...w })));
  }
  const first = mode === 'backfill';
  return [
    // day totals for the whole month in one report: the sales chart fills at once, and late corrections are picked up daily
    { specKey: 'sales_days', startDate: back(BACKFILL_DAYS), endDate: dataDay },
    ...eachDay(back(first ? BACKFILL_DAYS : SALES_REPULL_DAYS), dataDay).reverse().map((d) => ({ specKey: 'sales_traffic' as const, startDate: d, endDate: d })),
    { specKey: 'orders', startDate: back(first ? BACKFILL_DAYS : ORDERS_REPULL_DAYS), endDate: today },
    { specKey: 'listings', startDate: today, endDate: today },
    { specKey: 'fba_stock', startDate: today, endDate: today },
    ...windows(back(first ? RETURNS_BACKFILL_DAYS : RETURNS_REPULL_DAYS), dataDay, 30).flatMap((w) => [
      { specKey: 'fba_returns' as const, ...w }, { specKey: 'mfn_returns' as const, ...w },
    ]),
    { specKey: 'settlement_scan', startDate: addDays(today, -SETTLEMENT_SCAN_DAYS), endDate: today },
    { specKey: 'reimbursements', startDate: back(REIMBURSEMENT_DAYS), endDate: dataDay },
    ...ledgerMonths(dataDay, first ? 3 : 2).map((w) => ({ specKey: 'stock_ledger' as const, ...w })),
  ];
}

/** Whole calendar months ending with the month of `dataDay` (that one only up to `dataDay`), newest first. */
export function ledgerMonths(dataDay: string, n: number): { startDate: string; endDate: string }[] {
  const out = [{ startDate: `${dataDay.slice(0, 7)}-01`, endDate: dataDay }];
  while (out.length < n) {
    const endDate = addDays(out[out.length - 1].startDate, -1);
    out.push({ startDate: `${endDate.slice(0, 7)}-01`, endDate });
  }
  return out;
}

/** The body of Amazon's "create report" call. The end is never in the future: Amazon refuses that. */
export function reportRequest(spec: SpSpec, marketplaceId: string, startDate: string, endDate: string, alt: boolean, now = new Date()): Record<string, unknown> {
  const endOfDay = new Date(`${endDate}T23:59:59Z`);
  const latest = new Date(now.getTime() - 2 * 60_000);
  const body: Record<string, unknown> = {
    reportType: alt && spec.altReportType ? spec.altReportType : spec.reportType,
    marketplaceIds: [marketplaceId],
    dataStartTime: `${startDate}T00:00:00Z`,
    dataEndTime: (endOfDay > latest ? latest : endOfDay).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
  const options = spec.options?.(alt);
  if (options) body.reportOptions = options;
  return body;
}
