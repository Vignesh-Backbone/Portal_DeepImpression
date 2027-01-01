/**
 * A brand's full "Marketplace Dashboard", served by the Desk behind the client login.
 *
 * The page is the one the dashboard engine builds: it carries its history inside itself, after the SNAPSHOT marker, and
 * on its public address tops that up in the browser from a feed whose address holds a key. Here the top-up happens on
 * the server instead, from the same daily files on Google Drive, and the feed address is taken out, so the key never
 * reaches a browser. Nothing in this file touches the network: see loadMarketDashboard in commandCentreDrive.ts.
 */

/**
 * The brands whose full dashboard the Desk serves, by the name in their files (`<slug>_delta_<date>.json`).
 * The built page is kept on Drive as `<slug>_marketplace_dashboard.html` (an admin saves it from the Command Centre's
 * "Dashboard pages"); nothing is read from Netlify any more. `flipkart`: the brand has no dashboard engine, so its daily
 * figures are read from its Flipkart reports on Drive, files starting with this name (see flipkartRaw.ts).
 */
export const MARKET: Record<string, { label: string; /** every platform the brand sells on or is starting on, in order */ platforms: string[]; flipkart?: string; /** the start of its BigBasket report names (see bigbasketRaw.ts) */ bigbasket?: string; /** the start of its Blinkit report names (see blinkitRaw.ts) */ blinkit?: string;
  /** no page of its own on Drive yet: made from this brand's page, emptied, when it is opened (see blankPageFor) */ layout?: string; kam?: string; logo?: string;
  /** the money its figures are in, when that is not the money of the page it is made from */ currency?: string;
  /** the country the page is for, where a client has pages for more than one: its home groups them by it, and a login limited to a country sees only that country's */ region?: string;
  /** the start of its Cocoblu workbook names (see cocobluRaw.ts) */ cocoblu?: string;
  /** one page for several accounts: per platform, the name its daily files are saved under (`<name>_delta_<date>.json`) */ sources?: Record<string, string>;
  /** the title of the page named in `layout`, when that page is not a brand in this list */ layoutLabel?: string;
  /** the word under a platform's logo on this page, where it differs from the usual one */ captions?: Record<string, string>;
  /** its platforms are accounts of one marketplace: the bar says "All accounts" */ accounts?: boolean;
  /** its Zepto reports on Drive start with this (sales and stock, read like the Blinkit ones); Zepto gives sales at MRP, so the page's Blinkit sales are at MRP too */ zepto?: string;
  /** its Blinkit sales are the amount billed to customers (an order export), not units x MRP; not with `zepto` */ billed?: boolean;
  /** a private page: only these people (employee ids) may open it, whatever their role. It is no client's page, and it is left out of every list of brands (see isPrivateBrand) */ onlyFor?: string[] }> = {
  arabgraph: { label: 'Arabgraph', platforms: ['Amazon.ae', 'Noon'] },
  brita: { label: 'Brita', platforms: ['Amazon.in', 'Flipkart'] },
  'bsy-noni': { label: 'BSY Noni', platforms: ['Amazon.com'] },
  // BSY's other Amazon countries: each has its own money, so each is its own page, made from the US one
  'bsy-india': { label: 'BSY India', platforms: ['Amazon.in'], layout: 'bsy-noni', kam: 'Shiva', currency: 'INR' },
  'bsy-uk': { label: 'BSY UK', platforms: ['Amazon.co.uk'], layout: 'bsy-noni', kam: 'Shiva', currency: 'GBP' },
  fregor: { label: 'Fregor', platforms: ['Amazon.in', 'Flipkart', 'Blinkit'] },
  fulva: { label: 'Fulva', platforms: ['Amazon.in', 'Flipkart', 'Blinkit', 'Swiggy Instamart', 'BigBasket', 'Meesho'], bigbasket: 'Fulva_BigBasket_' },
  'hoi-polloi': { label: 'Hoi Polloi', platforms: ['Amazon.in', 'Flipkart'] },
  lenyes: { label: 'Lenyes', platforms: ['Amazon.in', 'Amazon Vendor (1P)'] },
  meghas: { label: "Megha's", platforms: ['Amazon.in'] },
  // Salpido: one page per country (Vineeth, 30 Dec 2026). India is one page for its four Amazon.in accounts, each a tile
  // to click, "All accounts" the total: Seller Central is the Salpido products of the Jins seller account; Cocoblu,
  // Clicktech (vendor Nibit Distribution) and Etrade are Amazon vendor (1P) partners. Each account's daily files are saved
  // under its own name; Cocoblu's units, stock and purchase orders come from its workbook a day on Drive. The page itself
  // is made from the old Cocoblu page, emptied.
  'salpido-india': { label: 'Salpido India', platforms: ['Amazon.in', 'Amazon (Cocoblu)', 'Amazon (Clicktech)', 'Amazon (Etrade)'], captions: { 'Amazon.in': 'Seller Central' }, accounts: true,
    layout: 'salpido-cocoblu', layoutLabel: 'Salpido (Cocoblu)', kam: 'Keerthi', currency: 'INR', region: 'India', cocoblu: 'Sales_Inv_Open PO_Salpido_',
    sources: { 'Amazon.in': 'salpido-seller', 'Amazon (Cocoblu)': 'salpido-cocoblu', 'Amazon (Clicktech)': 'salpido-clicktech', 'Amazon (Etrade)': 'salpido-etrade' } },
  'salpido-uae': { label: 'Salpido UAE', platforms: ['Amazon.ae', 'Noon'], accounts: true, region: 'UAE' },
  sahyapure: { label: 'Sahyapure', platforms: ['Amazon.in', 'Flipkart', 'Blinkit'], flipkart: 'Sahyapure_Flipkart_' },
  // HAMMER: dashboard only, no client record, and only Vineeth and Prejith Narayan may open it (Vineeth, 1 Jan 2027).
  // Its daily files are `hammer_delta_<date>.json` (and `…_kam.json`), each row naming its platform. The Amazon vendor
  // accounts are one tile until their names are known. The page is made from Sahyapure's, emptied.
  // Blinkit (Vineeth, 1 Jan 2027): read from the files the team uploads to the HAMMER folder on Drive, a month of orders
  // each (Hammer_Blinkit_Sales_Dec-2026.csv) and the stock workbook (Hammer_Blinkit_Inventory_SOH_<day>.xlsx); its sales
  // are what customers were billed, not MRP.
  hammer: { label: 'HAMMER', platforms: ['Amazon Vendor (1P)', 'Flipkart', 'Blinkit', 'Zepto', 'Swiggy Instamart'], captions: { 'Amazon Vendor (1P)': 'Vendor accounts' }, blinkit: 'Hammer_Blinkit_', zepto: 'Hammer_Zepto_',
    layout: 'sahyapure', kam: 'Vineeth', logo: '/client-logos/hammer.webp', onlyFor: ['cmx9vaffz0000qt851pq2qa1v', 'cmxfm3hf80001iz2wm4l2cweo'] },
  'shrikrishna-sweets': { label: 'Shrikrishna Sweets', platforms: ['Blinkit', 'Flipkart Minutes', 'First Club'], blinkit: 'Srikrishna_Sweets_Blinkit_', layout: 'sahyapure', kam: 'Vineeth', logo: '/client-logos/shrikrishna-sweets.webp' },
};

/** The logo shown for each platform (files in public/platform-logos), and a word under it where the logo alone is not enough. */
const PLATFORM_LOGO: Record<string, { logo: string; caption?: string }> = {
  'Amazon.in': { logo: 'amazon-in.webp' }, 'Amazon.ae': { logo: 'amazon-ae.webp' }, 'Amazon.com': { logo: 'amazon-com.webp' }, 'Amazon.co.uk': { logo: 'amazon.webp', caption: 'UK' },
  'Amazon Vendor (1P)': { logo: 'amazon-in.webp', caption: 'Vendor (1P)' }, 'Amazon (Cocoblu)': { logo: 'amazon-in.webp', caption: 'Cocoblu' },
  'Amazon (Clicktech)': { logo: 'amazon-in.webp', caption: 'Clicktech' }, 'Amazon (Etrade)': { logo: 'amazon-in.webp', caption: 'Etrade' },
  Noon: { logo: 'noon.webp' }, Flipkart: { logo: 'flipkart.webp' }, 'Flipkart Minutes': { logo: 'flipkart.webp', caption: 'Minutes' }, Blinkit: { logo: 'blinkit.webp' },
  'Swiggy Instamart': { logo: 'swiggy-instamart.webp' }, Zepto: { logo: 'zepto.webp' }, BigBasket: { logo: 'bigbasket.webp' }, Meesho: { logo: 'meesho.webp' }, 'First Club': { logo: 'first-club.webp' },
};
export const platformLogo = (name: string) => PLATFORM_LOGO[name] ? { ...PLATFORM_LOGO[name], logo: `/platform-logos/${PLATFORM_LOGO[name].logo}` } : null;
/** Is this the name of a private page, or of one of its daily files' brands ("hammer", "hammer-flipkart")? Such a brand is shown in no list. */
export const isPrivateBrand = (slug: string) => Object.entries(MARKET).some(([k, m]) => !!m.onlyFor && (slug === k || slug.startsWith(`${k}-`)));
/** May this person open this private page? Only the people it names: being an admin is not enough. */
export const mayOpenPrivate = (slug: string, userId: string | null | undefined) => !!userId && Object.hasOwn(MARKET, slug) && !!MARKET[slug].onlyFor?.includes(userId);
/** The private pages this person may open, for their menu. */
export const privatePagesFor = (userId: string | null | undefined) => Object.keys(MARKET).filter((slug) => mayOpenPrivate(slug, userId)).map((slug) => ({ slug, label: MARKET[slug].label, href: `${PRIVATE_PATH}${slug}` }));
export const PRIVATE_PATH = '/api/brand-dashboard/';
/** The Drive file holding a brand's built page. */
export const pageFileName = (slug: string) => `${slug}_marketplace_dashboard.html`;
export const MARKET_KEY = 'market-';
export const MARKET_LABEL = 'Your full dashboard';
export const MARKET_ABOUT = 'Sales, profit, advertising, stock and returns across your marketplaces, with date filters. Opens in a new tab.';

const MARK = '/*__SNAPSHOT__*/';
type Row = unknown[];
export type Tabs = Record<string, Row[]>;

/** Which cells say what a row's figures are about: the day, and for KAM uploads the day and the portal. As in the page itself. */
const SCOPE: Record<string, number[]> = { DB_SkuDaily: [0], DB_PnL_Daily: [0], KAM_Upload: [0, 1], DB_AdsDaily: [0], DB_AdsAsinDaily: [0] };

/** Where the JSON object starting at `from` ends (one past its closing brace), or -1. */
function objectEnd(s: string, from: number): number {
  if (s[from] !== '{') return -1;
  let depth = 0, inString = false;
  for (let i = from; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (inString) { if (c === 92) i++; else if (c === 34) inString = false; continue; }
    if (c === 34) inString = true;
    else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) return i + 1;
  }
  return -1;
}

/** The page cut around its built-in data. Null when it is not a Marketplace Dashboard page. */
export function splitPage(html: string): { before: string; tabs: Tabs; after: string } | null {
  const at = html.indexOf(MARK);
  if (at < 0) return null;
  const start = at + MARK.length, end = objectEnd(html, start);
  if (end < 0) return null;
  try {
    const tabs = (JSON.parse(html.slice(start, end)) as { tabs?: unknown }).tabs;
    if (!tabs || typeof tabs !== 'object') return null;
    return { before: html.slice(0, start), tabs: tabs as Tabs, after: html.slice(end) };
  } catch { return null; }
}

const isTab = (t: unknown): t is Row[] => Array.isArray(t) && Array.isArray(t[0]);
const day = (v: unknown) => String(v ?? '').slice(0, 10);
const scopeOf = (cols: number[]) => (r: Row) => cols.map((i) => (i === 0 ? day(r[0]) : String(r[i] ?? ''))).join('|');
/** What a row is (its day and every name on it), without its figures: a later file's row for the same thing replaces it. */
const identity = (r: Row) => r.map((c, i) => (i === 0 ? day(c) : typeof c === 'string' ? c : '')).join('|');

/**
 * The page's own data with the newer daily files laid over it. `files` are in the order they were saved.
 * For each daily tab: the days (or day and portal) the files cover replace those of the page; everything else stays.
 */
export function mergeTabs(base: Tabs, files: Tabs[]): Tabs {
  const out: Tabs = { ...base };
  for (const [name, cols] of Object.entries(SCOPE)) {
    const live = new Map<string, Row>();
    let head: Row | null = null;
    for (const f of files) {
      const t = f?.[name];
      if (!isTab(t)) continue;
      // a file laid out differently from the ones before it starts the tab again
      if (head && JSON.stringify(head) !== JSON.stringify(t[0])) live.clear();
      head = t[0];
      for (const r of t.slice(1)) if (Array.isArray(r) && day(r[0]).length === 10) live.set(identity(r), r);
    }
    if (!head || !live.size) continue;
    const old = base[name];
    if (!isTab(old) || JSON.stringify(old[0]) !== JSON.stringify(head)) {
      // nothing to lay it over (or another layout): keep the page's tab unless it has no rows at all
      if (!isTab(old) || old.length <= 1) out[name] = [head, ...sorted([...live.values()])];
      continue;
    }
    const key = scopeOf(cols), covered = new Set([...live.values()].map(key));
    out[name] = [old[0], ...sorted([...old.slice(1).filter((r) => !covered.has(key(r))), ...live.values()])];
  }
  return out;
}
const sorted = (rows: Row[]) => rows.sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0));

/** The last day any daily tab has figures for. */
export function lastDay(tabs: Tabs): string {
  let max = '';
  for (const name of ['DB_SkuDaily', 'KAM_Upload']) {
    const t = tabs[name];
    if (isTab(t)) for (const r of t.slice(1)) { const d = day(r[0]); if (d.length === 10 && d > max) max = d; }
  }
  return max;
}
export function metaOf(tabs: Tabs): Record<string, unknown> {
  const t = tabs.DB_Meta;
  return isTab(t) ? Object.fromEntries(t.slice(1).map((r) => [String(r[0]), r[1]])) : {};
}

/**
 * The page to send: its data topped up from the daily files, its "data up to" moved to the newest day, and the public
 * feed address removed. Null when the page is not the expected kind, or the address could not be removed.
 */
export function buildPage(html: string, files: Tabs[], updated?: string, replace: Tabs = {}, platforms?: string[], bar: PlatformBar = {}): string | null {
  const page = splitPage(html);
  if (!page) return null;
  const tabs = { ...mergeTabs(page.tabs, files), ...replace };
  const last = lastDay(tabs);
  if (isTab(tabs.DB_Meta)) {
    const meta = new Map(tabs.DB_Meta.slice(1).map((r) => [String(r[0]), r] as const));
    for (const k of ['data_to', 'period_to']) if (last > day(meta.get(k)?.[1])) meta.set(k, [k, last]);
    if (updated && (files.length || Object.keys(replace).length)) meta.set('updated', ['updated', updated]);
    if (platforms?.length) {
      const had = String(meta.get('portals')?.[1] ?? '').split(',').map((p) => p.trim()).filter(Boolean);
      meta.set('portals', ['portals', [...new Set([...platforms, ...had])].join(',')]);
    }
    tabs.DB_Meta = [tabs.DB_Meta[0], ...meta.values()];
  }
  const body = page.before + JSON.stringify({ tabs }).replace(/</g, '\\u003c') + page.after;
  const out = (platforms?.length ? withPlatformBar(body, platforms, livePlatforms(tabs), bar) : body)
    .replace(/((?:const|let|var)\s+LIVE_URL\s*=\s*)(["'])[^"'\n]*\2/, '$1""');
  // never send a page that still names the feed: its address carries a key
  return /script\.google\.com\/macros|[?&]token=[\w-]{6,}/.test(out) ? null : out;
}

/** The daily files of one brand: `<slug>_delta_<date>.json`, `…_kam.json`, `…_ads.json`. */
export function deltaFile(slug: string, name: string): { runDate: string } | null {
  const m = /^(.+)_delta_(\d{4}-\d{2}-\d{2})(?:_kam|_ads)?\.json$/.exec(name);
  return m && m[1] === slug ? { runDate: m[2] } : null;
}

/**
 * A new brand's page made from another brand's: the same page and script, with no figures in it yet, the new
 * brand's name and logo, and its own details (which platforms, who looks after it). The daily figures are laid over it
 * when it is served. Null when `html` is not a Marketplace Dashboard page.
 */
export function blankPageFor(html: string, from: string, to: { brand: string; kam: string; portals: string[]; source: string; logo?: string; currency?: string }): string | null {
  const page = splitPage(html);
  if (!page) return null;
  const tabs: Tabs = {};
  for (const [name, t] of Object.entries(page.tabs)) if (isTab(t)) tabs[name] = [t[0]];
  const meta: Record<string, unknown> = { ...metaOf(page.tabs), brand: to.brand, prepared_for: to.brand, kam: to.kam, portals: to.portals.join(','), source: to.source, amazon_portal: to.portals.includes('Amazon.in') ? 'Amazon.in' : to.portals.find((p) => /^Amazon\.[a-z.]+$/.test(p)) ?? '', ...(to.currency ? { currency: to.currency } : {}), data_from: '', data_to: '', period_from: '', period_to: '', updated: '', last_day_partial: '' };
  tabs.DB_Meta = [['key', 'value'], ...Object.entries(meta).map(([k, v]) => [k, v])];
  tabs.DB_Notes = [['note']];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let before = page.before.replace(new RegExp(`(<title>|<h1>)${esc(from)}( Marketplace Dashboard)`, 'gi'), `$1${to.brand.replace(/[<>&"]/g, '')}$2`);
  // a browser tab title that names the other brand in other words (no brackets, no "Marketplace") is replaced whole
  const tab = `<title>${to.brand.replace(/[<>&"]/g, '')} Marketplace Dashboard</title>`;
  before = before.replace(/<title>[^<]*<\/title>/i, () => tab);
  // the header's platform logos: only the platforms this brand sells on
  const PLATFORMS = ['Amazon.in', 'Amazon', 'Flipkart', 'Blinkit', 'Swiggy Instamart', 'BigBasket', 'Meesho', 'Zepto', 'Noon', 'JioMart', 'Myntra', 'Nykaa'];
  before = before.replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/g, (tag, alt: string) => (PLATFORMS.includes(alt) && !to.portals.includes(alt) ? '' : tag));
  if (to.logo) before = before.replace(new RegExp(`<img src="data:[^"]*" alt="${esc(from)}"`, 'i'), `<img src="${to.logo.replace(/"/g, '')}" alt="${to.brand.replace(/[<>&"]/g, '')}"`);
  return withPounds(before) + JSON.stringify({ tabs }) + withPounds(page.after);
}

/** The page names rupees, dollars and dirhams; pounds are added, so a UK page shows £ and not "GBP". */
const withPounds = (code: string) => code
  .replace("USD: '$', AED: 'AED '}", () => "USD: '$', GBP: '£', AED: 'AED '}")
  .replace("AED: 'UAE dirhams (AED)'}", () => "AED: 'UAE dirhams (AED)', GBP: 'British pounds (£)'}");

/** What is in stock today, as the page's product and stock tables. The words for each product's state are the page's own. */
export function stockTabs(portal: string, rows: { sku: string; asin: string; name: string; active: boolean; price: number; available: number; transfer: number; inbound: number; fbm: number; units: number[] }[], coverTarget = 20): Tabs {
  const products: Row[] = [['portal', 'sku', 'asin', 'product', 'category', 'cogs', 'category_source']];
  const inventory: Row[] = [['portal', 'sku', 'asin', 'product', 'price', 'fba_stock', 'own_stock', 'inbound', 'total_stock', 'units_7d', 'units_30d', 'drr_7d', 'days_cover', 'status', 'refill_qty', 'available', 'inbound_qty', 'in_transit', 'awd', 'booked', 'receiving', 'fc_transfer', 'self_ship']];
  for (const r of rows) {
    products.push([portal, r.sku, r.asin, r.name, '', '', '']);
    const u30 = r.units[0] ?? 0, stock = r.available + r.transfer + r.fbm;
    if (!r.active && !stock && !u30) continue;
    // sold per day over the last 30 days: the file has no figure for the last 7 on their own
    const drr = Math.round((u30 / 30) * 100) / 100, cover = drr > 0 ? Math.round(stock / drr) : null;
    const status = stock <= 0 && u30 > 0 ? 'Out of stock' : cover !== null && cover < coverTarget ? 'Replenish' : u30 === 0 ? 'No sales in 30 days' : cover !== null && cover > 90 ? 'Slow moving' : 'Healthy';
    const refill = cover !== null && cover < coverTarget ? Math.max(0, Math.ceil(drr * coverTarget - stock - r.inbound)) : 0;
    inventory.push([portal, r.sku, r.asin, r.name, r.price, r.available + r.transfer, r.fbm, r.inbound, stock, '', u30, drr, cover ?? '', status, refill, r.available, r.inbound, 0, 0, 0, 0, r.transfer, r.fbm]);
  }
  return { DB_Products: products, DB_Inventory: inventory };
}

/** The platforms with any figures in the page's daily tabs. */
export function livePlatforms(tabs: Tabs): string[] {
  const out = new Set<string>();
  for (const name of ['DB_SkuDaily', 'KAM_Upload']) {
    const t = tabs[name];
    if (!isTab(t)) continue;
    const at = t[0].indexOf('portal');
    if (at >= 0) for (const r of t.slice(1)) if (r[at]) out.add(String(r[at]));
  }
  return [...out];
}

/** How a page's platform bar differs from the usual: its own words under a logo, and "accounts" where the tiles are accounts of one marketplace. */
export interface PlatformBar { captions?: Record<string, string>; accounts?: boolean }

/**
 * The page with the brand's logo beside its title and a bar of platform logos under it: one per platform the brand is
 * on, "Not started" where it has no figures yet. Clicking a logo shows that platform only; "All" (or the same logo
 * again) shows every platform. It works the page's own platform filter, so every number follows.
 */
export function withPlatformBar(html: string, platforms: string[], live: string[], bar: PlatformBar = {}): string {
  const cfg = platforms.map((name) => ({ name, ...(platformLogo(name) ?? {}), ...(bar.captions?.[name] ? { caption: bar.captions[name] } : {}), live: live.includes(name) }));
  const noun = bar.accounts ? 'account' : 'platform';
  const css = `<style>
.bb-brand{height:60px;width:auto;max-width:170px;object-fit:contain;margin-right:14px;flex:none}
.bb-plats{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 2px;align-items:stretch}
.bb-plat{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:84px;padding:7px 10px;border:1.5px solid #e3e1ef;border-radius:10px;background:#fff;cursor:pointer;font:600 11px/1.2 system-ui,sans-serif;color:#2B236C}
.bb-plat img{height:24px;width:auto;display:block}
.bb-plat.on{border-color:#2B236C;box-shadow:0 0 0 2px rgba(43,35,108,.15)}
.bb-plat.off{opacity:.55}
.bb-plat small{font-weight:500;color:#8a86a6}
.bb-plat:focus-visible{outline:2px solid #f2a93b;outline-offset:2px}
</style>`;
  const script = `<script>(function(){
var C=${JSON.stringify(cfg).replace(/</g, '\\u003c')};
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
var h1=document.querySelector('h1'),cl=document.querySelector('.client img');
var lg=document.querySelector('meta[name="bb-brand-logo"]');
if(h1&&(cl||lg)&&!document.querySelector('.bb-brand')){var b=document.createElement('img');b.src=lg?lg.content:cl.src;b.alt=cl?cl.alt:'';b.className='bb-brand';var w=h1.parentElement;w.parentElement.insertBefore(b,w);}
var old=document.querySelector('.plats');if(old){var sep=old.nextElementSibling;old.remove();if(sep&&sep.className==='sep')sep.remove();}
var bar=document.createElement('div');bar.className='bb-plats';bar.setAttribute('role','group');bar.setAttribute('aria-label','${noun === 'account' ? 'Accounts' : 'Platforms'}');
bar.innerHTML='<button type="button" class="bb-plat" data-p="">All ${noun}s<small>'+C.length+' ${noun}'+(C.length===1?'':'s')+'</small></button>'+C.map(function(p){
  return '<button type="button" class="bb-plat'+(p.live?'':' off')+'" data-p="'+esc(p.name)+'" title="'+esc(p.name)+'">'+(p.logo?'<img src="'+esc(p.logo)+'" alt="'+esc(p.name)+'">':esc(p.name))+(p.caption?'<span>'+esc(p.caption)+'</span>':'')+(p.live?'':'<small>Not started</small>')+'</button>';}).join('');
var at=h1?h1.parentElement:null;if(at)at.appendChild(bar);else document.body.insertBefore(bar,document.body.firstChild);
function sync(){if(typeof F==='undefined')return;bar.querySelectorAll('.bb-plat').forEach(function(x){var p=x.getAttribute('data-p');var on=p?!!(F.portals&&F.portals.has(p)):!F.portals;x.classList.toggle('on',on);x.setAttribute('aria-pressed',on?'true':'false');});}
bar.addEventListener('click',function(e){var x=e.target.closest('.bb-plat');if(!x||typeof F==='undefined'||!RAW)return;var p=x.getAttribute('data-p');
  F.portals=(!p||(F.portals&&F.portals.size===1&&F.portals.has(p)))?null:new Set([p]);
  if(typeof pruneSkus==='function')pruneSkus();if(typeof buildFilters==='function')buildFilters();render();sync();});
if(typeof render==='function'){var r0=render;render=function(){var o=r0.apply(this,arguments);sync();return o;};}
sync();})();</script>`;
  const head = html.lastIndexOf('</head>');
  const withCss = head >= 0 ? html.slice(0, head) + css + html.slice(head) : css + html;
  const end = withCss.lastIndexOf('</body>');
  return end >= 0 ? withCss.slice(0, end) + script + withCss.slice(end) : withCss + script;
}

/**
 * A client with a page per marketplace (BSY: United States, India, UK, each in its own money) sees them all in the
 * platform bar: the other pages as tiles that open them. A page with one platform loses its "All platforms" tile, so
 * the bar reads as the list of marketplaces, this page's own marked.
 */
export function withOtherPages(html: string, own: string, pages: { label: string; platform: string; href: string }[]): string {
  if (!pages.length) return html;
  const cfg = pages.map((p) => ({ label: p.label, href: p.href, name: p.platform, logo: platformLogo(p.platform)?.logo }));
  const css = `<style>
.bb-plat.bb-go{text-decoration:none}
.bb-plat.bb-go:hover{border-color:#2B236C}
.bb-plats.bb-one .bb-plat[data-p]{border-color:#2B236C;box-shadow:0 0 0 2px rgba(43,35,108,.15)}
</style>`;
  const script = `<script>(function(){
var P=${JSON.stringify(cfg).replace(/</g, '\\u003c')},OWN=${JSON.stringify(own).replace(/</g, '\\u003c')};
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
var bar=document.querySelector('.bb-plats');if(!bar)return;
var mine=[].filter.call(bar.querySelectorAll('.bb-plat'),function(x){return x.getAttribute('data-p');});
if(mine.length===1){var all=bar.querySelector('.bb-plat[data-p=""]');if(all)all.remove();bar.classList.add('bb-one');
  if(!mine[0].querySelector('small')){var s=document.createElement('small');s.textContent=OWN;mine[0].appendChild(s);}}
bar.setAttribute('aria-label','Marketplaces');
P.forEach(function(p){var a=document.createElement('a');a.className='bb-plat bb-go';a.href=p.href;a.title='Open '+p.label;
  a.innerHTML=(p.logo?'<img src="'+esc(p.logo)+'" alt="'+esc(p.name)+'">':esc(p.name))+'<small>'+esc(p.label)+' \\u203a</small>';bar.appendChild(a);});
})();</script>`;
  const head = html.lastIndexOf('</head>');
  const withCss = head >= 0 ? html.slice(0, head) + css + html.slice(head) : css + html;
  const end = withCss.lastIndexOf('</body>');
  return end >= 0 ? withCss.slice(0, end) + script + withCss.slice(end) : withCss + script;
}

/** The page with the client's own logo (as kept on the Desk) named for its header. */
export function withBrandLogo(html: string, logoUrl: string | null | undefined): string {
  if (!logoUrl || !/^(https:\/\/|\/)[^"<>\s]*$/.test(logoUrl)) return html;
  const tag = `<meta name="bb-brand-logo" content="${logoUrl.replace(/&/g, '&amp;')}">`;
  const at = html.indexOf('</head>');
  return at >= 0 ? html.slice(0, at) + tag + html.slice(at) : tag + html;
}
