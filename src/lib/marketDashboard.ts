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
export const MARKET: Record<string, { label: string; flipkart?: string }> = {
  arabgraph: { label: 'Arabgraph' },
  brita: { label: 'Brita' },
  'bsy-noni': { label: 'BSY Noni' },
  fregor: { label: 'Fregor' },
  fulva: { label: 'Fulva' },
  'hoi-polloi': { label: 'Hoi Polloi' },
  lenyes: { label: 'Lenyes' },
  meghas: { label: "Megha's" },
  'salpido-cocoblu': { label: 'Salpido Cocoblu' },
  'salpido-uae': { label: 'Salpido UAE' },
  sahyapure: { label: 'Sahyapure', flipkart: 'Sahyapure_Flipkart_' },
};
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
export function buildPage(html: string, files: Tabs[], updated?: string, replace: Tabs = {}): string | null {
  const page = splitPage(html);
  if (!page) return null;
  const tabs = { ...mergeTabs(page.tabs, files), ...replace };
  const last = lastDay(tabs);
  if (isTab(tabs.DB_Meta)) {
    const meta = new Map(tabs.DB_Meta.slice(1).map((r) => [String(r[0]), r] as const));
    for (const k of ['data_to', 'period_to']) if (last > day(meta.get(k)?.[1])) meta.set(k, [k, last]);
    if (updated && (files.length || Object.keys(replace).length)) meta.set('updated', ['updated', updated]);
    tabs.DB_Meta = [tabs.DB_Meta[0], ...meta.values()];
  }
  const out = (page.before + JSON.stringify({ tabs }).replace(/</g, '\\u003c') + page.after)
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
export function blankPageFor(html: string, from: string, to: { brand: string; kam: string; portals: string[]; source: string; logo?: string }): string | null {
  const page = splitPage(html);
  if (!page) return null;
  const tabs: Tabs = {};
  for (const [name, t] of Object.entries(page.tabs)) if (isTab(t)) tabs[name] = [t[0]];
  const meta: Record<string, unknown> = { ...metaOf(page.tabs), brand: to.brand, prepared_for: to.brand, kam: to.kam, portals: to.portals.join(','), source: to.source, amazon_portal: to.portals.includes('Amazon.in') ? 'Amazon.in' : '', data_from: '', data_to: '', period_from: '', period_to: '', updated: '', last_day_partial: '' };
  tabs.DB_Meta = [['key', 'value'], ...Object.entries(meta).map(([k, v]) => [k, v])];
  tabs.DB_Notes = [['note']];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let before = page.before.replace(new RegExp(`(<title>|<h1>)${esc(from)}( Marketplace Dashboard)`, 'g'), `$1${to.brand.replace(/[<>&"]/g, '')}$2`);
  // the header's platform logos: only the platforms this brand sells on
  const PLATFORMS = ['Amazon.in', 'Amazon', 'Flipkart', 'Blinkit', 'Swiggy Instamart', 'BigBasket', 'Meesho', 'Zepto', 'Noon', 'JioMart', 'Myntra', 'Nykaa'];
  before = before.replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/g, (tag, alt: string) => (PLATFORMS.includes(alt) && !to.portals.includes(alt) ? '' : tag));
  if (to.logo) before = before.replace(new RegExp(`<img src="data:[^"]*" alt="${esc(from)}"`), `<img src="${to.logo.replace(/"/g, '')}" alt="${to.brand.replace(/[<>&"]/g, '')}"`);
  return before + JSON.stringify({ tabs }) + page.after;
}
