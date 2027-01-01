/**
 * Command Centre data, read straight from Google Drive. Nothing is copied into the database.
 *
 * The morning run saves one small file per brand per day in the brand's Dashboard_Data folder:
 *   <brand>_delta_<yyyy-MM-dd>.json       Amazon sales per SKU per day (tab DB_SkuDaily)
 *   <brand>_delta_<yyyy-MM-dd>_kam.json   other portals, from the KAM uploads (tab KAM_Upload)
 *
 * The portal reads them with its own read-only robot account (COMMAND_CENTRE_SERVICE_ACCOUNT_JSON), which can
 * see only the folders that were shared with its email. This is kept apart from the Drive connection used for
 * payslips and finance, which stays limited to files the portal made itself.
 */
import { createSign } from 'crypto';
import { DriveError, parseServiceAccount } from '@/lib/google/drive';
import { WEEK, buildAll, daysBetween, earliestNeeded, mergeLines, shiftDay, tabRows, type CommandCentreData, type DeltaRow, type Line, type Period } from '@/lib/commandCentre';
import { planRows, walletSheetRows, type PlanSheet, type WalletSheet } from '@/lib/kamHome';
import { readStockFile, type StockFile } from '@/lib/productActions';
import { BOAT_DATA_FILE, BOAT_PAGE_FILE, boatDeltas, type BoatPayload } from '@/lib/commandCentreBoat';
import { istDayKey } from '@/lib/recurringSchedule';
import * as XLSX from 'xlsx';
import { MARKET, isPrivateBrand, blankPageFor, buildPage, deltaFile, lastDay, pageFileName, splitPage, stockTabs, type Tabs } from '@/lib/marketDashboard';
import { flipkartTabs, rawFile, widenToCells, type Parsed } from '@/lib/flipkartRaw';
import { bbFile, bigbasketTabs, type BbParsed } from '@/lib/bigbasketRaw';
import { BLINKIT, GRN_TO_EXPIRY, ZEPTO, zeptoAdsSheets, invoicePrices, zeptoUnpriced, blinkitTabs, isOrderExport, isZeptoSales, isZeptoStock, joinTabs, orderExportRows, shelfLife, stockOnHandRows, withQuickCommerce, withStockAge, zeptoSalesRows, zeptoStockRows, type BlinkitParsed } from '@/lib/blinkitRaw';
import { COCOBLU, cocobluDays, cocobluFile, cocobluTabs, vendorValues, type CocobluBook } from '@/lib/cocobluRaw';
import { accountsTabs } from '@/lib/accountsPage';
import { SKU_HEAD, daysOfFiles, loadSpFeeds, loadSpStock, overlayRows, pnlTab, recordsOf, toTab, type SpFeed } from '@/lib/amazon/sp/brandFeed';
import { loadSpStockFiles } from '@/lib/amazon/sp/brandStock';

const API = 'https://www.googleapis.com/drive/v3';
const NAME = /^(.+)_delta_(\d{4}-\d{2}-\d{2})(_kam)?\.json$/;
const WEEKS = 3;          // each file holds 7 days, so 3 files give the last 7 days, the 7 before and a 3-week chart; longer periods read more
const CACHE_MS = 10 * 60_000;

const key = () => parseServiceAccount(process.env.COMMAND_CENTRE_SERVICE_ACCOUNT_JSON);
export const commandCentreAccount = () => key()?.client_email ?? null;

let token: { value: string; expires: number } | null = null;
async function accessToken(): Promise<string> {
  const k = key();
  if (!k) throw new DriveError('The Command Centre is not connected to Google Drive yet.', 0, 'not_configured');
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
  const now = Math.floor(Date.now() / 1000), aud = k.token_uri ?? 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud, iat: now, exp: now + 3600 }))}`;
  const assertion = `${unsigned}.${b64(createSign('RSA-SHA256').update(unsigned).sign(k.private_key))}`;
  const res = await fetch(aud, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(15_000) });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new DriveError(`Google refused the Command Centre sign-in: ${json.error_description ?? res.status}`, res.status, 'auth');
  token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return token.value;
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new DriveError(`Google Drive error ${res.status} while reading the Command Centre files.`, res.status);
  return res;
}

interface Found { id: string; name: string; modifiedTime: string; brand: string; runDate: string; kind: 'sales' | 'kam' }

/** Every daily file the robot can see from the last `days` days. */
async function listFiles(days: number): Promise<Found[]> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const q = `name contains '_delta_' and mimeType = 'application/json' and trashed = false and modifiedTime > '${since}'`;
  const all = new Map<string, Found>(); // every copy: two runs can save the same name, and both are read
  let pageToken = '';
  for (let page = 0; page < 30; page++) {
    const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)).json()) as { files?: { id: string; name: string; modifiedTime: string }[]; nextPageToken?: string };
    for (const f of r.files ?? []) {
      const m = NAME.exec(f.name);
      if (m) all.set(f.id, { ...f, brand: m[1], runDate: m[2], kind: m[3] ? 'kam' : 'sales' }); // _ads and _detail files are not used yet
    }
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return [...all.values()];
}

/** Of one brand's files of one kind: the latest, then the latest at least 7 days older, and so on. */
export function pickWeekly<T extends { runDate: string }>(files: T[], weeks = WEEKS): T[] {
  const sorted = [...files].sort((a, b) => b.runDate.localeCompare(a.runDate));
  const out: T[] = [];
  let limit = '9999-12-31';
  for (const f of sorted) {
    if (out.length >= weeks) break;
    if (f.runDate <= limit) { out.push(f); limit = shiftDay(f.runDate, -7); }
  }
  return out;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

/** The newest file of that exact name the robot can see (boAt's engine saves over the same two files every morning). */
async function newestNamed(name: string): Promise<{ id: string; modifiedTime: string } | null> {
  const q = `name = '${name}' and trashed = false`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; modifiedTime: string }[] };
  return r.files?.[0] ?? null;
}
const download = async (id: string) => (await get(`${API}/files/${id}?alt=media&supportsAllDrives=true`)).text();

async function boatRows(days: number): Promise<DeltaRow[]> {
  const f = await newestNamed(BOAT_DATA_FILE);
  if (!f) return [];
  return boatDeltas(JSON.parse(await download(f.id)) as BoatPayload, istDayKey(new Date(f.modifiedTime)), f.modifiedTime, days);
}

/** Full dashboards that an engine saves on Google Drive as one finished page each. The portal serves them as they are. */
/** `region`: the country a page covers, so a client with pages for several countries sees them grouped (Double Horse: India and UAE). */
/** `downloads`: workbooks the engine saves on Drive next to the page, offered from the page's Download button. */
export const DASHBOARDS: Record<string, { file: string; label: string; brand: string; needs?: string; clientLabel?: string; about?: string; region?: string; downloads?: { file: string; label: string }[] }> = {
  boat: { file: BOAT_PAGE_FILE, label: 'boAt · Noon + Amazon', brand: 'boat', needs: 'let DATA = {', clientLabel: 'Noon UAE, Noon KSA and Amazon UAE', about: 'Sales, advertising, stock, returns and action items. Updated every morning, Monday to Saturday.',
    downloads: [{ file: 'Boat_UAE_Noon_Report.xlsx', label: 'Noon UAE report (Excel)' }, { file: 'Boat_KSA_Noon_Report.xlsx', label: 'Noon KSA report (Excel)' }] },   // `needs` tells a real page from the placeholder
  'dh-ads': { file: 'DH_Manjilas_Dashboard.html', label: 'Double Horse · Ads & Sales', brand: 'double-horse', region: 'India', clientLabel: 'Amazon · Ads & Sales', about: 'Amazon India sales, advertising and stock.' },
  'dh-noon': { file: 'DH_Noon_Dashboard.html', label: 'Double Horse · Noon', brand: 'double-horse', region: 'UAE', clientLabel: 'Noon · Sales & Ads', about: 'Noon UAE sales, advertising, stock and returns.',
    downloads: [{ file: 'DH_Noon_Ads_Performance.xlsx', label: 'Ads performance report (Excel)' }, { file: 'DH_Noon_Sales_Inventory.xlsx', label: 'Sales & inventory report (Excel)' }, { file: 'DH_Noon_GobbleCube_Variance.xlsx', label: 'GobbleCube vs actual, by month (Excel)' }] },
};
const pages = new Map<string, { at: number; html: string; saved: string }>();
/** One dashboard page, as last saved on Drive. Null when the key is unknown or no page has been saved yet. */
export async function loadDashboardPage(key: string, fresh = false): Promise<{ html: string; saved: string } | null> {
  const d = Object.hasOwn(DASHBOARDS, key) ? DASHBOARDS[key] : null;
  if (!d) return null;
  const hit = pages.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit;
  const f = await newestNamed(d.file);
  if (!f) return null;
  const html = await download(f.id);
  if (d.needs && !html.includes(d.needs)) return null;
  const page = { at: Date.now(), html, saved: f.modifiedTime };
  pages.set(key, page);
  return page;
}

/** One of a dashboard's workbooks (its `downloads`, by position), as last saved on Drive. Null when there is none. */
export async function loadDashboardFile(key: string, n: number): Promise<{ name: string; data: Buffer } | null> {
  const d = Object.hasOwn(DASHBOARDS, key) ? DASHBOARDS[key] : null;
  const want = d?.downloads?.[n];
  if (!want) return null;
  const f = await newestNamed(want.file);
  if (!f) return null;
  return { name: want.file, data: Buffer.from(await (await get(`${API}/files/${f.id}?alt=media&supportsAllDrives=true`)).arrayBuffer()) };
}

/** The download links for a dashboard's workbooks, under `base` (the page's own address), keeping its query (`?as=`). */
export const dashboardFiles = (key: string, base: string, query = '') =>
  (Object.hasOwn(DASHBOARDS, key) ? DASHBOARDS[key].downloads ?? [] : []).map((f, i) => ({ label: f.label, href: `${base}/file/${i}${query}` }));

interface Raw { at: number; today: string; weeks: number; rows: DeltaRow[]; files: number; unreadable: string[] }
/**
 * Daily files whose sales another brand already shows, so they are not a brand of their own here. Nibit Distribution UAE is
 * boAt's Amazon.ae vendor account: boAt's own file carries those sales (Vineeth, 30 Dec 2026).
 */
const IN_ANOTHER_BRAND = new Set(['nibit-distribution-uae']);

let cache: Raw | null = null;

/** The daily files for the last `weeks` weeks, kept for 10 minutes. A longer read also serves every shorter period. */
async function loadRows(today: string, weeks: number, fresh: boolean): Promise<Raw> {
  if (!fresh && cache && cache.today === today && cache.weeks >= weeks && Date.now() - cache.at < CACHE_MS) return cache;
  const groups = new Map<string, Found[]>();
  for (const f of await listFiles(weeks * 7 + 10)) { if (IN_ANOTHER_BRAND.has(f.brand) || isPrivateBrand(f.brand)) continue;   // a private page's files are read only for that page
    const k = `${f.brand}|${f.kind}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(f); }
  // one run date a week per brand, and every copy saved for that run date (at most 4, newest first)
  const wanted = [...groups.values()].flatMap((g) => {
    const dates = new Set(pickWeekly([...new Map(g.map((f) => [f.runDate, f])).values()], weeks).map((f) => f.runDate));
    return [...dates].flatMap((d) => g.filter((f) => f.runDate === d).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 4));
  });
  const unreadable: string[] = [];
  const rows = await inBatches(wanted, 12, async (f): Promise<DeltaRow | null> => {
    try {
      const json = JSON.parse(await (await get(`${API}/files/${f.id}?alt=media&supportsAllDrives=true`)).text()) as { tabs?: unknown };
      return { brand: f.brand, kind: f.kind, runDate: f.runDate, tabs: json.tabs ?? {}, stamp: f.modifiedTime };
    } catch { unreadable.push(f.name); return null; }
  });
  const boat = await boatRows(weeks * 7).catch(() => { unreadable.push(BOAT_DATA_FILE); return [] as DeltaRow[]; });
  const blinkit = await blinkitDeltas().catch(() => { unreadable.push('Blinkit reports'); return [] as DeltaRow[]; });
  const read = rows.filter((r): r is DeltaRow => !!r);
  const cocoblu = await cocobluDeltas(read).catch(() => { unreadable.push('Cocoblu workbooks'); return [] as DeltaRow[]; });
  // accounts connected to Desk: their sales, units and orders come from Desk's own Amazon data, laid over the files
  const own = await spRows(read, today, weeks).catch(() => [] as DeltaRow[]);
  cache = { at: Date.now(), today, weeks, rows: [...read, ...own, ...boat, ...blinkit, ...cocoblu], files: wanted.length + (boat.length ? 1 : 0) + blinkit.length + cocoblu.length, unreadable };
  return cache;
}

/** One extra "file" per connected brand: Desk's own sales for the days it covers, with the ads and profit of the files' lines. */
async function spRows(read: DeltaRow[], today: string, weeks: number): Promise<DeltaRow[]> {
  const feeds = await loadSpFeeds(shiftDay(today, -(weeks * 7 + 10)), today);
  const bySlug = new Map<string, SpFeed[]>();
  for (const f of feeds) bySlug.set(f.slug, [...(bySlug.get(f.slug) ?? []), f]);
  const out: DeltaRow[] = [];
  for (const [slug, fs] of bySlug) {
    const files = read.filter((r) => r.brand === slug && r.kind === 'sales').sort((a, b) => a.runDate.localeCompare(b.runDate) || (a.stamp ?? '').localeCompare(b.stamp ?? ''));
    const tab = toTab(SKU_HEAD, overlayRows(recordsOf(files.map((f) => f.tabs)).rows, fs));
    if (tab && tab.length > 1) out.push({ brand: slug, kind: 'sales', runDate: today, tabs: { DB_SkuDaily: tab }, stamp: '9999-12-31T00:00:00.000Z' });
  }
  return out;
}

/** Every brand for the period asked for. `only` keeps the brands a person may see (and their alerts). */
export async function loadCommandCentre(today: string, fresh = false, period: Period = WEEK, only?: (slug: string) => boolean): Promise<CommandCentreData & { files: number; unreadable: string[] }> {
  const weeks = Math.min(60, Math.max(WEEKS, Math.ceil(daysBetween(earliestNeeded(period, today), today) / 7) + 1));
  const raw = await loadRows(today, weeks, fresh);
  return { ...buildAll(only ? raw.rows.filter((r) => only(r.brand)) : raw.rows, today, period), files: raw.files, unreadable: raw.unreadable };
}

/** Every brand's day, platform and SKU lines for the last `days` days, with no limit on the number of SKUs (planning needs them all). */
export async function loadLines(today: string, days: number, only?: (slug: string) => boolean, fresh = false): Promise<Map<string, Line[]>> {
  const raw = await loadRows(today, Math.min(60, Math.ceil(days / 7) + 1), fresh), byBrand = new Map<string, DeltaRow[]>();
  for (const r of raw.rows) { if (only && !only(r.brand)) continue; if (!byBrand.has(r.brand)) byBrand.set(r.brand, []); byBrand.get(r.brand)!.push(r); }
  const from = shiftDay(today, -days);
  return new Map([...byBrand].map(([slug, rows]) => [slug, mergeLines(rows).filter((l) => l.date >= from)]));
}

// ── for "My Brands": the monthly plan sheets and the Amazon stock figures ────────────────────────────────────────────

const PLAN_NAME = /^Plan_(.+)_(\d{4}-\d{2})$/;
let planCache: { at: number; month: string; sheets: PlanSheet[] } | null = null;

/**
 * Every brand's plan sheet for one month ("Plan_Fulva_2026-12"), read as the KAM filled it. The sheets sit in the
 * brand folders on Drive, which the robot account can already read. A sheet that cannot be read is left out.
 */
export async function loadPlans(month: string, fresh = false): Promise<PlanSheet[]> {
  if (!fresh && planCache && planCache.month === month && Date.now() - planCache.at < CACHE_MS) return planCache.sheets;
  const q = `name contains 'Plan_' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=1000&fields=files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string }[] };
  const newest = new Map<string, { id: string; name: string; brand: string }>();   // newest first, so the first copy of a name wins
  for (const f of r.files ?? []) { const m = PLAN_NAME.exec(f.name.trim()); if (m && m[2] === month && !newest.has(m[1].toLowerCase())) newest.set(m[1].toLowerCase(), { id: f.id, name: f.name, brand: m[1] }); }
  const sheets = (await inBatches([...newest.values()], 8, async (f): Promise<PlanSheet | null> => {
    try { return { ...f, rows: planRows(await (await get(`${API}/files/${f.id}/export?mimeType=text/csv`)).text()) }; } catch { return null; }
  })).filter((s): s is PlanSheet => !!s);
  planCache = { at: Date.now(), month, sheets };
  return sheets;
}

const WALLET_NAME = /^(.+?)\s*[–—-]\s*Ads Wallet Balance$/i;
let walletCache: { at: number; sheets: WalletSheet[] } | null = null;

/** Every brand's "<Brand> – Ads Wallet Balance" sheet from the brand folders. A sheet that cannot be read is left out. */
export async function loadWalletSheets(fresh = false): Promise<WalletSheet[]> {
  if (!fresh && walletCache && Date.now() - walletCache.at < CACHE_MS) return walletCache.sheets;
  const q = `name contains 'Ads Wallet Balance' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=1000&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string }[] };
  const files = (r.files ?? []).map((f) => ({ id: f.id, brand: WALLET_NAME.exec(f.name.trim())?.[1] ?? '' })).filter((f) => f.brand);
  const sheets = (await inBatches(files, 8, async (f): Promise<WalletSheet | null> => {
    try { return { brand: f.brand, rows: walletSheetRows(await (await get(`${API}/files/${f.id}/export?mimeType=text/csv`)).text()) }; } catch { return null; }
  })).filter((s): s is WalletSheet => !!s);
  walletCache = { at: Date.now(), sheets };
  return sheets;
}

const STOCK_NAME = /^(.+)_detail_(\d{4}-\d{2}-\d{2})_asin\.json$/;
let stockCache: { at: number; byBrand: Map<string, Map<string, number>> } | null = null;

/**
 * Amazon stock in hand per brand, from the newest "<brand>_detail_<date>_asin.json" of the last few days (tab
 * ASIN_Daily, column available_stock). Keyed by seller SKU and by ASIN, since the sales files use either.
 */
export async function loadAmazonStock(fresh = false): Promise<Map<string, Map<string, number>>> {
  if (!fresh && stockCache && Date.now() - stockCache.at < CACHE_MS) return stockCache.byBrand;
  const since = new Date(Date.now() - 6 * 864e5).toISOString();
  const q = `name contains '_detail_' and mimeType = 'application/json' and trashed = false and modifiedTime > '${since}'`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=1000&fields=files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string }[] };
  const newest = new Map<string, { id: string; brand: string; runDate: string }>();
  for (const f of r.files ?? []) { const m = STOCK_NAME.exec(f.name); if (m && (!newest.has(m[1]) || newest.get(m[1])!.runDate < m[2])) newest.set(m[1], { id: f.id, brand: m[1], runDate: m[2] }); }
  const byBrand = new Map<string, Map<string, number>>();
  await inBatches([...newest.values()], 8, async (f) => {
    try {
      const json = JSON.parse(await download(f.id)) as { tabs?: unknown };
      const rows = tabRows(json.tabs, 'ASIN_Daily').sort((a, b) => String(a.date).localeCompare(String(b.date))), stock = new Map<string, number>();   // in date order: the latest figure wins
      for (const row of rows) {
        const n = row.available_stock == null || row.available_stock === '' ? NaN : Number(row.available_stock);
        if (!Number.isFinite(n)) continue;
        // only stock that sits in Amazon's warehouses: a seller-fulfilled product always reads 0 here
        if (row.fulfillment != null && row.fulfillment !== '' && !/fba|afn/i.test(String(row.fulfillment))) continue;
        for (const key of [row.sku, row.asin]) { const k = String(key ?? '').replace(/^"+|"+$/g, '').trim(); if (k) stock.set(k, n); }
      }
      if ([...stock.values()].some((v) => v > 0)) byBrand.set(f.brand, stock);   // all zeros means the file carries no real stock figure
    } catch { /* a file that cannot be read simply gives no stock figures */ }
  });
  // a brand whose seller account is connected to Desk: the count Desk read from Amazon itself takes the file's place
  for (const [slug, stock] of await loadSpStock(istDayKey()).catch(() => new Map<string, Map<string, number>>())) byBrand.set(slug, stock);
  stockCache = { at: Date.now(), byBrand };
  return byBrand;
}

const STOCK_FILE = /^(.+)_stock_(\d{4}-\d{2}-\d{2})\.json$/;
export interface StockFiles { now: StockFile; earlier: StockFile | null }
let stockFiles: { at: number; byBrand: Map<string, StockFiles> } | null = null;

/** Per brand, the newest "<brand>_stock_<date>.json" and the one from about a week before it (6 to 12 days older), if there is one. */
export async function loadStockFiles(fresh = false): Promise<Map<string, StockFiles>> {
  if (!fresh && stockFiles && Date.now() - stockFiles.at < CACHE_MS) return stockFiles.byBrand;
  const since = new Date(Date.now() - 20 * 864e5).toISOString();
  const q = `name contains '_stock_' and mimeType = 'application/json' and trashed = false and modifiedTime > '${since}'`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=1000&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string }[] };
  const groups = new Map<string, Map<string, string>>();   // brand → run date → file; the last saved copy of a day comes first
  for (const f of r.files ?? []) { const m = STOCK_FILE.exec(f.name); if (!m) continue; const g = groups.get(m[1]) ?? new Map<string, string>(); if (!g.has(m[2])) g.set(m[2], f.id); groups.set(m[1], g); }
  const byBrand = new Map<string, StockFiles>();
  await inBatches([...groups.entries()], 8, async ([brand, g]) => {
    const dates = [...g.keys()].sort().reverse(), newest = dates[0], before = dates.find((d) => { const age = daysBetween(d, newest); return age >= 6 && age <= 12; });
    const read = async (d: string) => readStockFile(brand, d, JSON.parse(await download(g.get(d)!)));
    try { byBrand.set(brand, { now: await read(newest), earlier: before ? await read(before).catch(() => null) : null }); } catch { /* an unreadable file gives no actions */ }
  });
  // a brand whose seller account is connected to Desk: stock, listings and units sold come from Desk's own Amazon data;
  // only the ads figures are still taken from the file
  for (const [slug, own] of await loadSpStockFiles(istDayKey()).catch(() => new Map<string, never>())) {
    const had = byBrand.get(slug);
    byBrand.set(slug, {
      now: { brand: slug, runDate: own.now.runDate, marketplace: had?.now.marketplace ?? own.marketplace, rows: own.now.rows, ads: had?.now.ads ?? null },
      earlier: own.earlier ? { brand: slug, runDate: own.earlier.runDate, marketplace: had?.now.marketplace ?? own.marketplace, rows: own.earlier.rows, ads: null } : had?.earlier ?? null,
    });
  }
  stockFiles = { at: Date.now(), byBrand };
  return byBrand;
}

const marketPages = new Map<string, { at: number; html: string; saved: string; kam?: unknown[][] }>();
const MARKET_CACHE_MS = 15 * 60_000;
const istStamp = (iso: string) => `${new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')} IST`;

/** Forget a brand's built page, so the next open reads it again (after a new page is saved). */
export const forgetMarketPage = (slug: string) => { marketPages.delete(slug); };

/** Whether each brand's page is on Drive, and when it was saved. */
export async function marketPagesOnDrive(): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  await inBatches(Object.keys(MARKET), 6, async (slug) => { out[slug] = (await newestNamed(pageFileName(slug)).catch(() => null))?.modifiedTime ?? null; });
  return out;
}

const SHEET = 'application/vnd.google-apps.spreadsheet';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** A file's bytes; a Google Sheet comes back as an Excel file. */
const bytes = async (id: string, mimeType = '') => Buffer.from(await (await get(mimeType === SHEET
  ? `${API}/files/${id}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`
  : `${API}/files/${id}?alt=media&supportsAllDrives=true`)).arrayBuffer());

/** The rows of a report's first sheet that has any (the sales report's is "Sales Report"; its "Help" sheet comes first). */
function sheetRows(buf: Buffer, kind: 'sales' | 'ads' | 'inventory'): Record<string, unknown>[] {
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
  const names = kind === 'sales' ? wb.SheetNames.filter((n) => /sales report/i.test(n)) : wb.SheetNames.slice(0, 1);
  const ws = wb.Sheets[names[0] ?? wb.SheetNames[0]];
  if (!ws) return [];
  // Flipkart saves its sales report with a sheet size of the heading row alone (A1:BH1), so every order below it
  // would be skipped: size the sheet from the cells it really holds.
  widenToCells(ws);
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: true });
}

/** A Flipkart-only brand's reports from the last 35 days, read and turned into dashboard tabs. */
async function flipkartData(prefix: string): Promise<{ daily: Tabs; replace: Tabs; newest: string | null }> {
  const since = new Date(Date.now() - 40 * 864e5).toISOString();
  const q = `name contains '${prefix.replace(/'/g, '')}' and trashed = false and modifiedTime > '${since}'`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=300&fields=files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string; modifiedTime: string; mimeType: string }[] };
  const found = (r.files ?? []).map((f) => ({ ...f, file: rawFile(prefix, f.name) })).filter((f) => f.file && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps')))
    .sort((x, y) => x.modifiedTime.localeCompare(y.modifiedTime));
  const parsed: Parsed = { sales: [], ads: [], inventory: null };
  const newestInv = found.filter((f) => f.file!.kind === 'inventory').pop();
  await inBatches(found.filter((f) => f.file!.kind !== 'inventory' || f === newestInv), 8, async (f) => {
    try {
      const rows = sheetRows(await bytes(f.id, f.mimeType), f.file!.kind);
      if (f.file!.kind === 'inventory') parsed.inventory = { file: f.file!, rows: rows.slice(1) }; // its second row explains the columns
      else parsed[f.file!.kind].push({ file: f.file!, rows });
    } catch { /* a file that cannot be read gives no figures */ }
  });
  // keep the order they were saved in, so the later copy of a day wins
  const order = new Map(found.map((f, i) => [f.file, i]));
  parsed.sales.sort((x, y) => (order.get(x.file) ?? 0) - (order.get(y.file) ?? 0));
  parsed.ads.sort((x, y) => (order.get(x.file) ?? 0) - (order.get(y.file) ?? 0));
  return { ...flipkartTabs(parsed), newest: found.at(-1)?.modifiedTime ?? null };
}

/** A brand's BigBasket reports from the last 70 days (two months of month-to-date files), read and turned into upload rows. */
async function bigbasketData(prefix: string): Promise<{ daily: Tabs; newest: string | null }> {
  const since = new Date(Date.now() - 70 * 864e5).toISOString();
  const q = `name contains '${prefix.replace(/'/g, '')}' and trashed = false and modifiedTime > '${since}'`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=300&fields=files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string; modifiedTime: string; mimeType: string }[] };
  const found = (r.files ?? []).map((f) => ({ ...f, file: bbFile(prefix, f.name) })).filter((f) => f.file && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps')))
    .sort((x, y) => x.file!.to.localeCompare(y.file!.to) || x.modifiedTime.localeCompare(y.modifiedTime));
  // per kind and month only the newest file counts (all are month to date); for stock, only the newest of all
  const keep = new Map<string, (typeof found)[number]>();
  for (const f of found) keep.set(f.file!.kind === 'stock' ? 'stock' : `${f.file!.kind}|${f.file!.to.slice(0, 7)}`, f);
  const parsed: BbParsed = { daily: [], products: [], stock: null };
  await inBatches([...keep.values()], 6, async (f) => {
    try {
      // a CSV is read as text, so its "2026-12-13 00:00:00" stays that day whatever the server's time zone
      const wb = XLSX.read(await bytes(f.id, f.mimeType), /\.csv$/i.test(f.name) ? { type: 'buffer', raw: true } : { type: 'buffer', cellDates: true });
      const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: true });
      if (f.file!.kind === 'stock') parsed.stock = { file: f.file!, grid };
      else parsed[f.file!.kind].push({ file: f.file!, grid });
    } catch { /* a file that cannot be read gives no figures */ }
  });
  return { daily: bigbasketTabs(parsed), newest: found.at(-1)?.modifiedTime ?? null };
}

/**
 * The small workbooks a brand keeps beside its reports (its price masters, its account reconciliation): every file
 * whose name starts with `prefix` and matches `test`, newest first, each as its sheets' rows of cells.
 */
export async function brandBooks(prefix: string, test: RegExp): Promise<{ name: string; modifiedTime: string; sheets: { name: string; rows: unknown[][] }[] }[]> {
  const q = `name contains '${prefix.replace(/'/g, '')}' and trashed = false`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string; modifiedTime: string; mimeType: string }[] };
  const files = (r.files ?? []).filter((f) => f.name.toLowerCase().startsWith(prefix.toLowerCase()) && test.test(f.name) && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps')))
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
  return inBatches(files, 3, async (f) => {
    const wb = XLSX.read(await bytes(f.id, f.mimeType), { type: 'buffer', raw: true });
    return { name: f.name, modifiedTime: f.modifiedTime, sheets: wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: true }) })) };
  });
}

/** Every account reconciliation workbook the robot can see, any brand's: "<Brand>_<Platform>_Account_Reco_<period>.xlsx". Names only. */
export async function recoFiles(): Promise<{ id: string; name: string; modifiedTime: string }[]> {
  const q = `name contains 'Account_Reco' and trashed = false`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string; modifiedTime: string; mimeType: string }[] };
  return (r.files ?? []).filter((f) => /\.xlsx?$/i.test(f.name) && !f.mimeType.startsWith('application/vnd.google-apps')).map(({ id, name, modifiedTime }) => ({ id, name, modifiedTime }));
}

/** One of those workbooks, as its sheets' rows of cells. */
export async function recoBook(f: { id: string; name: string; modifiedTime: string }): Promise<{ name: string; modifiedTime: string; sheets: { name: string; rows: unknown[][] }[] }> {
  const wb = XLSX.read(await bytes(f.id), { type: 'buffer', raw: true });
  return { name: f.name, modifiedTime: f.modifiedTime, sheets: wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: true }) })) };
}

/** A brand's Blinkit reports from the last 13 months (month-to-date files), read and turned into dashboard tabs. */
/** Large files already read (an order export is 50 MB a month), by file, for as long as they are not saved again. */
const blinkitRead = new Map<string, { modifiedTime: string; rows: Record<string, unknown>[] }>();

async function blinkitData(prefix: string, portal: string = BLINKIT, basis: 'billed' | 'mrp' = 'mrp', entered?: Map<string, number>): Promise<{ daily: Tabs; replace: Tabs; newest: string | null; shelf: Map<string, number>; /** Zepto: sales are at the brand's invoice prices */ priced: boolean; /** sold products with no invoice price */ unpriced: number }> {
  const since = new Date(Date.now() - 400 * 864e5).toISOString();
  const q = `name contains '${prefix.replace(/'/g, '')}' and trashed = false and modifiedTime > '${since}'`;
  type F = { id: string; name: string; modifiedTime: string; mimeType: string };
  const all: F[] = [];
  let pageToken = '';
  for (let i = 0; i < 5; i++) {
    const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)).json()) as { files?: F[]; nextPageToken?: string };
    all.push(...(r.files ?? []));
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  const found = all.map((f) => ({ ...f, file: rawFile(prefix, f.name) })).filter((f) => f.file && f.file.kind !== 'ads' && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps')))
    .sort((x, y) => x.modifiedTime.localeCompare(y.modifiedTime));
  // the stock files, newest first: the newest is used unless it was saved with headings alone (Shrikrishna's file of
  // 30 Dec 2026 was), when the one before it stands in. Vineeth, 30 Dec 2026: "pull the SKU level inventory".
  const stocks = found.filter((f) => f.file!.kind === 'inventory').sort((x, y) => x.file!.to.localeCompare(y.file!.to) || x.modifiedTime.localeCompare(y.modifiedTime)).reverse().slice(0, 4);
  // Of the files that start on the same day (month to date), only the two that run furthest are read: the second
  // stands in when the newest was saved with headings alone. At most 120 files, the latest.
  const byStart = new Map<string, typeof found>();
  for (const f of found) if (f.file!.kind === 'sales') byStart.set(f.file!.from, [...(byStart.get(f.file!.from) ?? []), f]);
  const wanted = [...byStart.values()].flatMap((l) => l.sort((x, y) => x.file!.to.localeCompare(y.file!.to) || x.modifiedTime.localeCompare(y.modifiedTime)).slice(-2))
    .sort((x, y) => x.file!.to.localeCompare(y.file!.to)).slice(-120).sort((x, y) => x.modifiedTime.localeCompare(y.modifiedTime));
  // the brand's invoice prices to the platform (<prefix>Invoice_Price), kept beside the reports; an empty list changes nothing
  const sheetRows = async (f: F) => { const wb = XLSX.read(await bytes(f.id, f.mimeType), /\.csv$/i.test(f.name) ? { type: 'buffer', raw: true } : { type: 'buffer', cellDates: false }); return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: true }); };
  const priceFile = all.filter((f) => /invoice[\s_-]*price/i.test(f.name) && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps'))).sort((x, y) => x.modifiedTime.localeCompare(y.modifiedTime)).pop();
  let prices = new Map<string, number>();
  if (priceFile) try { prices = invoicePrices(await sheetRows(priceFile)); } catch (e) { console.error('invoice price file', priceFile.name, (e as Error).message); }
  // prices the brand's team entered on the dashboard fill the gaps: a price from the invoices always wins
  let typed = 0;
  for (const [k, v] of entered ?? []) if (!prices.has(k)) { prices.set(k, v); typed += v; }
  let unpriced = 0;
  const stamp = prices.size ? `|${priceFile?.modifiedTime ?? ''}|${entered?.size ?? 0}|${typed}` : '';
  const read = async (f: (typeof found)[number]) => {
    const kept = blinkitRead.get(f.id + stamp);
    if (kept && kept.modifiedTime === f.modifiedTime) return kept.rows;
    const data = await bytes(f.id, f.mimeType);
    let rows: Record<string, unknown>[];
    // an order export (a line per order, tens of MB a month) is summed per day, product and city as it is read
    if (/\.csv$/i.test(f.name) && isOrderExport(data.subarray(0, 2000).toString('utf8').split(/\r?\n/)[0])) rows = orderExportRows(data.toString('utf8'), 30, basis);
    else {
      // a CSV is read as text, so its days stay as written whatever the server's time zone
      const wb = XLSX.read(data, /\.csv$/i.test(f.name) ? { type: 'buffer', raw: true } : { type: 'buffer', cellDates: false }), ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: true });
      // Zepto's own reports (HAMMER) are put into the same cells
      if (isZeptoSales(rows)) { if (prices.size) unpriced = Math.max(unpriced, zeptoUnpriced(rows, prices)); rows = zeptoSalesRows(rows, 30, prices); } else if (isZeptoStock(rows)) rows = zeptoStockRows(rows);
      // the "Stock On Hand" workbook has two lines above its headings
      if (f.file?.kind === 'inventory' && !rows.some((r) => String(r.item_id ?? '').trim())) { const soh = stockOnHandRows(XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, raw: true })); if (soh.length) rows = soh; }
    }
    // a month that has ended is not saved again: its rows are kept while the server stays up
    if (data.length > 2_000_000) blinkitRead.set(f.id + stamp, { modifiedTime: f.modifiedTime, rows });
    return rows;
  };
  // ads: the three files that run furthest (each covers weeks), every sheet of each
  const adFiles = all.map((f) => ({ ...f, file: rawFile(prefix, f.name) })).filter((f) => f.file?.kind === 'ads' && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps')))
    .sort((x, y) => x.file!.to.localeCompare(y.file!.to) || x.modifiedTime.localeCompare(y.modifiedTime)).slice(-3);
  const parsed: BlinkitParsed = { sales: [], inventory: null, ads: [] };
  // an ads file that cannot be read leaves the ads out; sales and stock still show
  parsed.ads = (await inBatches(adFiles, 3, async (f) => {
    try {
      const wb = XLSX.read(await bytes(f.id, f.mimeType), /\.csv$/i.test(f.name) ? { type: 'buffer', raw: true } : { type: 'buffer', cellDates: false });
      const sheets = wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: true }) }));
      return { file: f.file!, sheets: portal === ZEPTO ? zeptoAdsSheets(sheets) : sheets };
    } catch (e) { console.error('blinkit ads file', f.name, (e as Error).message); return null; }
  })).filter((x): x is NonNullable<typeof x> => !!x);
  // a sales file that cannot be read is an error, not a gap: a page with days quietly missing would mislead
  parsed.sales = await inBatches(wanted, 3, async (f) => ({ file: f.file!, rows: await read(f) }));
  for (const f of stocks) {
    const rows = await read(f);
    if (!rows.some((r) => String(r.item_id ?? '').trim())) continue;
    parsed.inventory = { file: f.file!, rows };
    break;
  }
  // the shelf-life list the team keeps beside the reports (<prefix>Shelf_Life.csv); without it no expiry is estimated
  let shelf = new Map<string, number>();
  const lifeFile = all.filter((f) => /shelf[\s_-]*life/i.test(f.name) && (f.mimeType === SHEET || !f.mimeType.startsWith('application/vnd.google-apps'))).sort((x, y) => x.modifiedTime.localeCompare(y.modifiedTime)).pop();
  if (lifeFile) try { shelf = shelfLife(await read({ ...lifeFile, file: null })); } catch (e) { console.error('blinkit shelf life file', lifeFile.name, (e as Error).message); }
  return { ...blinkitTabs(parsed, portal), newest: [...found, ...adFiles, ...(priceFile && prices.size ? [priceFile] : [])].map((f) => f.modifiedTime).sort().pop() ?? null, shelf, priced: portal === ZEPTO && prices.size > 0, unpriced };
}

/**
 * A brand's Cocoblu workbooks (one a working day, each holding the month so far): the newest three, and the last two
 * sent for each of the two months before, so a month that has ended keeps its last days.
 */
async function cocobluBooks(prefix: string): Promise<{ books: CocobluBook[]; newest: string | null }> {
  const since = new Date(Date.now() - 100 * 864e5).toISOString();
  // the name is matched from its first word; the rest of it is checked here
  const q = `name contains '${prefix.split(' ')[0].replace(/'/g, '')}' and trashed = false and modifiedTime > '${since}'`;
  const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=files(id,name,modifiedTime,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json()) as { files?: { id: string; name: string; modifiedTime: string; mimeType: string }[] };
  const found = (r.files ?? []).map((f) => ({ ...f, day: cocobluFile(prefix, f.name)?.day ?? '' })).filter((f) => f.day)
    .sort((x, y) => x.day.localeCompare(y.day) || x.modifiedTime.localeCompare(y.modifiedTime));
  // a workbook sent on a day holds sales up to the day before: the month it is for is that day's
  const byMonth = new Map<string, typeof found>();
  for (const f of found) { const m = shiftDay(f.day, -1).slice(0, 7); byMonth.set(m, [...(byMonth.get(m) ?? []), f]); }
  const months = [...byMonth.keys()].sort().slice(-3);
  const wanted = months.flatMap((m, i) => byMonth.get(m)!.slice(i === months.length - 1 ? -3 : -2));
  const books = await inBatches(wanted, 4, async (f): Promise<CocobluBook> => {
    const wb = XLSX.read(await bytes(f.id, f.mimeType), { type: 'buffer', cellDates: false });
    const sheet = (name: string) => wb.Sheets[wb.SheetNames.find((n) => n.trim().toLowerCase() === name) ?? ''];
    const cells = (name: string) => (sheet(name) ? XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet(name), { defval: null, raw: true }) : []);
    return { day: f.day, sale: sheet('sale') ? XLSX.utils.sheet_to_json<unknown[]>(sheet('sale'), { header: 1, defval: null, raw: true }) : [], inv: cells('inv'), po: cells('po') };
  });
  return { books, newest: wanted.map((f) => f.modifiedTime).sort().pop() ?? null };
}

/** Brands with a Cocoblu workbook: its units per day as daily rows for the Command Centre and My Brands, valued from the brand's own daily files. */
async function cocobluDeltas(read: DeltaRow[]): Promise<DeltaRow[]> {
  const out: DeltaRow[] = [];
  for (const [key, m] of Object.entries(MARKET)) {
    if (!m.cocoblu) continue;
    const { books, newest } = await cocobluBooks(m.cocoblu);
    const brand = m.sources?.[COCOBLU] ?? key;   // on a page for several accounts, the name Cocoblu's own daily files carry
    const mine = read.filter((r) => r.brand === brand && r.kind === 'sales').sort((a, b) => a.runDate.localeCompare(b.runDate) || (a.stamp ?? '').localeCompare(b.stamp ?? ''));
    const { values, names } = vendorValues(mine.map((r) => r.tabs as Tabs));
    const kam = cocobluTabs(books, { values, names }).daily.KAM_Upload;
    // saved a moment after the newest file, so for the same product and day its row is the one kept
    if (newest && kam) out.push({ brand, kind: 'kam', runDate: istDayKey(), tabs: { KAM_Upload: kam }, stamp: new Date().toISOString() });
  }
  return out;
}

/** The brands whose figures come only from their Blinkit reports, as daily rows for the Command Centre and My Brands. */
async function blinkitDeltas(): Promise<DeltaRow[]> {
  const out: DeltaRow[] = [];
  for (const [brand, m] of Object.entries(MARKET)) {
    if (!m.blinkit || m.onlyFor) continue;   // a private page's figures are read only for that page
    const d = await blinkitData(m.blinkit, BLINKIT, m.billed ? 'billed' : 'mrp');
    if (d.newest && d.daily.KAM_Upload) out.push({ brand, kind: 'kam', runDate: istDayKey(new Date(d.newest)), tabs: { KAM_Upload: d.daily.KAM_Upload }, stamp: d.newest });
  }
  return out;
}

/** One brand's daily files (`<slug>_delta_<date>…json`) saved after `since`, oldest first, and when the newest was saved. */
async function deltaTabs(slug: string, since: string): Promise<{ files: Tabs[]; newest: string | undefined }> {
  const q = `name contains '${slug}_delta_' and mimeType = 'application/json' and trashed = false and modifiedTime > '${since}'`;
  const found: { id: string; name: string; modifiedTime: string; runDate: string }[] = [];
  let pageToken = '';
  for (let i = 0; i < 5; i++) {
    const r = (await (await get(`${API}/files?q=${encodeURIComponent(q)}&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)).json()) as { files?: { id: string; name: string; modifiedTime: string }[]; nextPageToken?: string };
    for (const f of r.files ?? []) { const d = deltaFile(slug, f.name); if (d) found.push({ ...f, runDate: d.runDate }); }
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  found.sort((a, b) => a.runDate.localeCompare(b.runDate) || a.modifiedTime.localeCompare(b.modifiedTime));
  const files = (await inBatches(found.slice(-240), 12, async (f): Promise<Tabs | null> => {
    try { return ((JSON.parse(await download(f.id)) as { tabs?: Tabs }).tabs) ?? null; } catch { return null; }
  })).filter((t): t is Tabs => !!t);
  // a brand connected to Desk: its own sales for the days these files hold (and any day after them), with the files' ads and profit
  const feeds = await loadSpFeeds(shiftDay(since.slice(0, 10), -8), istDayKey(), slug).catch(() => [] as SpFeed[]);
  if (feeds.length) {
    const { head, rows } = recordsOf(files);
    const days = daysOfFiles(feeds, rows), laid = overlayRows(rows, days), tab = toTab(head ?? SKU_HEAD, laid), pnl = pnlTab(laid, days);
    // the daily profit rows too: Desk's own, for the days it speaks for
    if (tab && tab.length > 1) files.push({ DB_SkuDaily: tab, ...(pnl ? { DB_PnL_Daily: pnl } : {}) } as Tabs);
  }
  return { files, newest: found.map((f) => f.modifiedTime).sort().pop() };
}

/**
 * A brand's full Marketplace Dashboard, ready to send to its own client (see marketDashboard.ts).
 * The built page is the copy saved on Drive (`<slug>_marketplace_dashboard.html`); the daily files saved since are
 * laid over it here, on the server. Null when no page has been saved for the brand. `emptyOk`: a page made from
 * another brand's is sent even before its first daily file, every platform reading "Not started".
 */
/** The invoice prices a brand's team entered on its dashboard for one platform (none if they cannot be read: the page still shows). */
async function enteredFor(slug: string, platform: string): Promise<Map<string, number>> {
  try { return await (await import('@/lib/brandPrices')).enteredPrices(slug, platform); } catch (e) { console.error('entered prices', slug, (e as Error).message); return new Map(); }
}

/**
 * What a quick-commerce page's platforms sold and spent on ads, a line per day and product, as the page itself shows
 * it: [date, platform, product id, product, units, sales value, orders, ad spend, ad sales, stock]. For the brand's
 * profit and loss; empty for a page without such platforms.
 */
export async function loadMarketSold(slug: string): Promise<unknown[][]> {
  await loadMarketDashboard(slug, false, true);
  return (marketPages.get(slug)?.kam ?? []).slice(1);
}

export async function loadMarketDashboard(slug: string, fresh = false, emptyOk = false): Promise<{ html: string; saved: string } | null> {
  const m = Object.hasOwn(MARKET, slug) ? MARKET[slug] : null;
  if (!m) return null;
  const hit = marketPages.get(slug);
  if (!fresh && hit && Date.now() - hit.at < MARKET_CACHE_MS) return hit;
  const own = await newestNamed(pageFileName(slug));
  const onDrive = own ?? (m.layout ? await newestNamed(pageFileName(m.layout)) : null);
  if (!onDrive) return null;
  let raw = await download(onDrive.id);
  if (!own && m.layout) {
    const blank = blankPageFor(raw, (Object.hasOwn(MARKET, m.layout) ? MARKET[m.layout].label : m.layoutLabel) ?? '', { brand: m.label, kam: m.kam ?? '', portals: m.platforms, source: m.currency ? 'Kwick Metrics (Amazon)' : 'Daily reports on Google Drive', logo: m.logo, currency: m.currency });
    if (!blank) return null;
    raw = blank;
  }
  const bar = { captions: m.captions, accounts: m.accounts };
  if (m.blinkit || m.zepto) {
    // Zepto reports sales at MRP alone. A brand marked `billed` keeps its Blinkit sales as billed beside it
    // (Vineeth, 1 Jan 2027: "Blinkit billed"), so on such a page the two platforms are on different bases.
    const basis = m.billed ? 'billed' : 'mrp';
    const none = { daily: {} as Tabs, replace: {} as Tabs, newest: null as string | null, shelf: new Map<string, number>(), priced: false, unpriced: 0 };
    const [bl, zp] = [m.blinkit ? await blinkitData(m.blinkit, BLINKIT, basis) : none, m.zepto ? await blinkitData(m.zepto, ZEPTO, 'mrp', await enteredFor(slug, ZEPTO)) : none];
    const bk = { daily: joinTabs(bl.daily, zp.daily), replace: joinTabs(bl.replace, zp.replace), newest: [bl.newest, zp.newest].filter((x): x is string => !!x).sort().pop() ?? null, shelf: new Map([...zp.shelf, ...bl.shelf]) };
    if (!own && !bk.newest && !emptyOk) return null;   // nothing uploaded yet: "being prepared", not an empty page
    // beside the stock: when each product last reached each warehouse (the PO tracker's GRN dates) and its shelf life.
    // The page still shows its stock when the tracker cannot be read.
    let received = new Map<string, string>();
    try { received = await (await import('@/lib/flipkartPo/received')).lastReceived(); } catch (e) { console.error('blinkit last received', (e as Error).message); }
    const replace = withStockAge(bk.replace, received, new Map([...GRN_TO_EXPIRY, ...bk.shelf]));   // the brand's file wins over a figure kept in Desk
    const html = buildPage(raw, Object.keys(bk.daily).length ? [bk.daily] : [], bk.newest ? istStamp(bk.newest) : undefined, replace, m.platforms, bar);
    if (!html) return null;
    const built = { at: Date.now(), kam: bk.daily.KAM_Upload as unknown[][] | undefined, html: withQuickCommerce(html, replace, basis !== 'billed' ? (zp.priced ? 'Sales (Blinkit MRP, Zepto invoice)' : undefined) : !m.zepto ? 'Sales (billed)' : zp.priced ? 'Sales (Blinkit billed, Zepto invoice)' : 'Sales (Blinkit billed, Zepto MRP)',
      !m.zepto ? '' : zp.priced ? `Zepto sales value is units sold at ${m.label}\u2019s invoice price to Zepto${zp.unpriced ? `; ${zp.unpriced} product${zp.unpriced === 1 ? ' has' : 's have'} no invoice price yet and count${zp.unpriced === 1 ? 's' : ''} as \u20b90 (fill them under Prices and costs)` : ''}` : 'Zepto has no invoice prices yet, so its sales value is the MRP value'), saved: bk.newest ?? onDrive.modifiedTime };
    marketPages.set(slug, built);
    return built;
  }
  if (m.sources) {
    // one page for several accounts: each account's daily files (the newest 240 each) are laid over the empty page
    const page = splitPage(raw);
    if (!page) return null;
    const since = new Date(Date.now() - 400 * 864e5).toISOString(), accounts = Object.entries(m.sources);
    const [cb, stock, ...read] = await Promise.all([m.cocoblu ? cocobluBooks(m.cocoblu) : null, loadStockFiles().catch(() => null), ...accounts.map(([, name]) => deltaTabs(name, since))]);
    const { files, replace } = accountsTabs(accounts.map(([platform, name], i) => ({ platform, files: read[i].files, stock: stock?.get(name)?.now?.rows ?? null })), cb ? { books: cb.books, poHead: page.tabs.DB_OpenPO?.[0] } : null);
    if (!files.length) return null;   // no figures yet: "being prepared", not an empty page
    const newest = [cb?.newest, ...read.map((r) => r.newest)].filter((x): x is string => !!x).sort().pop();
    const html = buildPage(raw, files, newest ? istStamp(newest) : undefined, replace, m.platforms, bar);
    if (!html) return null;
    const built = { at: Date.now(), html, saved: newest ?? onDrive.modifiedTime };
    marketPages.set(slug, built);
    return built;
  }
  if (m.cocoblu) {
    // its own saved page, with the workbooks' units, stock and open purchase orders; the rupee value of a day comes from
    // the Amazon vendor figures in its daily files, which are not laid over the page themselves
    const page = splitPage(raw);
    if (!page) return null;
    const [cb, amz] = await Promise.all([cocobluBooks(m.cocoblu), deltaTabs(slug, new Date(Date.now() - 45 * 864e5).toISOString())]);
    const { rest, values, names } = vendorValues(amz.files, cocobluDays(cb.books));
    const tabs = cocobluTabs(cb.books, { values, names, poHead: page.tabs.DB_OpenPO?.[0] });
    const files = [...rest, ...(Object.keys(tabs.daily).length ? [tabs.daily] : [])];
    const newest = [cb.newest, amz.newest].filter((x): x is string => !!x).sort().pop();
    const html = buildPage(raw, files, newest ? istStamp(newest) : undefined, tabs.replace, m.platforms, bar);
    if (!html) return null;
    const built = { at: Date.now(), html, saved: newest ?? onDrive.modifiedTime };
    marketPages.set(slug, built);
    return built;
  }
  if (m.flipkart) {
    // a brand with Flipkart reports may also have Amazon daily files (Kwick Metrics via n8n): both are laid over the page
    const [fk, amz, bb] = await Promise.all([flipkartData(m.flipkart), deltaTabs(slug, new Date(Date.now() - 35 * 864e5).toISOString()), m.bigbasket ? bigbasketData(m.bigbasket) : null]);
    const files = [...amz.files, ...(Object.keys(fk.daily).length ? [fk.daily] : []), ...(bb && Object.keys(bb.daily).length ? [bb.daily] : [])];
    const newest = [fk.newest, amz.newest, bb?.newest].filter((x): x is string => !!x).sort().pop();
    const html = buildPage(raw, files, newest ? istStamp(newest) : undefined, fk.replace, m.platforms, bar);
    if (!html) return null;
    const built = { at: Date.now(), html, saved: newest ?? onDrive.modifiedTime };
    marketPages.set(slug, built);
    return built;
  }
  const page = splitPage(raw);
  if (!page) return null;
  // daily files saved since a week before the page's last day (each holds 7 days), at most 5 weeks back
  const last = lastDay(page.tabs), floor = new Date(Date.now() - 35 * 864e5).toISOString();
  const from = last ? new Date(new Date(`${last}T00:00:00Z`).getTime() - 8 * 864e5).toISOString() : floor;
  // a page made from another brand's has no history of its own: every daily file kept on Drive is read (the newest 240)
  const since = !own ? new Date(Date.now() - 400 * 864e5).toISOString() : from > floor ? from : floor;
  const [{ files: deltas, newest: dNewest }, bb, stock] = await Promise.all([deltaTabs(slug, since), m.bigbasket ? bigbasketData(m.bigbasket) : null, !own ? loadStockFiles().then((s) => s.get(slug)?.now ?? null).catch(() => null) : null]);
  if (!own && !deltas.length && !emptyOk) return null;   // no figures yet: "being prepared", not an empty page
  // BigBasket rows go last, so for their days they take the place of any BigBasket rows in the page or the daily files
  const files = [...deltas, ...(bb && Object.keys(bb.daily).length ? [bb.daily] : [])];
  const newest = [dNewest, bb?.newest].filter((x): x is string => !!x).sort().pop();
  // its product names and today's stock come from the brand's newest stock file
  // a page made from another brand's with no stock file (an Amazon vendor account): its product names come with its daily files
  const listed = !own && !stock ? deltas.map((f) => f.DB_Products).filter((t) => Array.isArray(t) && t.length > 1).pop() : undefined;
  const html = buildPage(raw, files, newest ? istStamp(newest) : undefined, stock ? stockTabs(m.platforms[0], stock.rows) : listed ? { DB_Products: listed } : {}, m.platforms, bar);
  if (!html) return null;
  const built = { at: Date.now(), html, saved: newest ?? onDrive.modifiedTime };
  marketPages.set(slug, built);
  return built;
}

/** The n8n Mail Log sheet (info@ mail log, Brand map, WhatsApp log), shared read-only with the robot. */
export const MAIL_LOG_SHEET = process.env.MAIL_LOG_SHEET_ID || '1h8Iv2zvdUbeA-ZZ3Fpm4jpLnJeZ7Zw-_317M1EqZYMw';

/** The named tabs of the Mail Log sheet, as rows keyed by their heading. Missing tabs come back empty. */
export async function loadMailLogTabs(names: string[]): Promise<Record<string, Record<string, unknown>[]>> {
  const wb = XLSX.read(await bytes(MAIL_LOG_SHEET, SHEET), { type: 'buffer', cellDates: false });
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const n of names) {
    const ws = wb.Sheets[n];
    out[n] = ws ? XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true }) : [];
  }
  return out;
}
