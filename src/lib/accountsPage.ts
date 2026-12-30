/**
 * One dashboard page for several accounts of a marketplace (Salpido India: Seller Central, Cocoblu, Clicktech, Etrade).
 * Each account's daily files are saved under its own name; here they become what is laid over the one, empty page, with
 * the products and stock of all the accounts listed together.
 */
import { COCOBLU, cocobluTabs, vendorValues, type CocobluBook } from '@/lib/cocobluRaw';
import { INV_HEAD, PRODUCTS_HEAD } from '@/lib/flipkartRaw';
import { stockTabs, type Tabs } from '@/lib/marketDashboard';

type Row = unknown[];
/** A seller account's platform ("Amazon.in"), as against a vendor partner's ("Amazon (Cocoblu)"): only it has profit figures. */
const SELLER = /^Amazon\.[a-z.]+$/;
/** The tabs the daily run writes. Older files under the same names hold rows of the pages this one replaces: they are not read. */
const DAILY = new Set(['DB_SkuDaily', 'DB_Products', 'DB_PnL_Daily']);

export interface Account { platform: string; /** its daily files, oldest first */ files: Tabs[]; /** today's stock, for an account with a stock file */ stock?: Parameters<typeof stockTabs>[1] | null }

/**
 * `files`: laid over the page in this order. `replace`: the products, stock and open purchase orders of all accounts.
 * With Cocoblu's workbooks, its units, stock and purchase orders come from them and its daily files only give the rupee
 * value of a day. Profit per day is kept for the seller account alone: a vendor account has none, and the page's
 * profit table has one row a day.
 */
export function accountsTabs(accounts: Account[], cocoblu?: { books: CocobluBook[]; poHead?: Row } | null): { files: Tabs[]; replace: Tabs } {
  const files: Tabs[] = [], products: Row[] = [], inventory: Row[] = [], replace: Tabs = {};
  let vendor: ReturnType<typeof vendorValues> | null = null;
  for (const a of accounts) {
    const own = a.files.map((f) => Object.fromEntries(Object.entries(f ?? {}).filter(([tab]) => DAILY.has(tab) && (tab !== 'DB_PnL_Daily' || SELLER.test(a.platform)))) as Tabs);
    if (a.platform === COCOBLU && cocoblu) { vendor = vendorValues(own); continue; }
    const listed = own.map((f) => f.DB_Products).filter((t) => Array.isArray(t) && t.length > 1).pop();
    if (a.stock) { const t = stockTabs(a.platform, a.stock); products.push(...t.DB_Products.slice(1)); inventory.push(...t.DB_Inventory.slice(1)); }
    else if (listed) products.push(...listed.slice(1));
    for (const f of own) { const daily = Object.fromEntries(Object.entries(f).filter(([tab]) => tab !== 'DB_Products')) as Tabs; if (Object.keys(daily).length) files.push(daily); }
  }
  if (cocoblu) {
    const tabs = cocobluTabs(cocoblu.books, { values: vendor?.values, names: vendor?.names, poHead: cocoblu.poHead });
    if (Object.keys(tabs.daily).length) files.push(tabs.daily);
    products.push(...(tabs.replace.DB_Products ?? []).slice(1));
    inventory.push(...(tabs.replace.DB_Inventory ?? []).slice(1));
    if (tabs.replace.DB_OpenPO) replace.DB_OpenPO = tabs.replace.DB_OpenPO;
  }
  if (products.length) replace.DB_Products = [PRODUCTS_HEAD, ...products];
  if (inventory.length) replace.DB_Inventory = [INV_HEAD, ...inventory];
  return { files, replace };
}
