import { describe, expect, it } from 'vitest';
import { AGE_HEAD, FEEDER_HEAD, GRN_TO_EXPIRY, blinkitAds, blinkitSales, blinkitTabs, shelfLife, stockKey, withQuickCommerce, withStockAge, type BlinkitFile } from './blinkitRaw';
import { rawFile } from './flipkartRaw';
import { blankPageFor, buildPage, MARKET, platformLogo, splitPage } from './marketDashboard';
import { clientNames, slugMatches } from './commandCentreScope';

const P = 'Srikrishna_Sweets_Blinkit_';
const file = (name: string, rows: Record<string, unknown>[]): BlinkitFile => ({ file: rawFile(P, name)!, rows });
const sale = (date: string, item: string, city: string, qty: string, mrp: string) => ({ item_id: item, item_name: `Item ${item}`, city_name: city, category: 'Sweet Tooth', date, qty_sold: qty, mrp });

describe('blinkit reports', () => {
  it('reads the names the files are saved with', () => {
    expect(rawFile(P, `${P}Sales_01-21-Dec-2026.csv`)).toEqual({ kind: 'sales', from: '2026-12-01', to: '2026-12-21' });
    expect(rawFile(P, `${P}Inventory_22-Dec-2026.csv`)).toEqual({ kind: 'inventory', from: '2026-12-22', to: '2026-12-22' });
    expect(rawFile(P, `${P}Sales_23-Dec-2026.csv`)).toEqual({ kind: 'sales', from: '2026-12-23', to: '2026-12-23' });
  });

  it('reads a stock file saved with a word before its date, and a range across months', () => {
    expect(rawFile(P, `${P}Inventory_SOH_28-Dec-2026.csv`)).toEqual({ kind: 'inventory', from: '2026-12-28', to: '2026-12-28' });
    expect(rawFile(P, `${P}Sales_28-Sep-27-Dec-2026.csv`)).toEqual({ kind: 'sales', from: '2026-09-28', to: '2026-12-27' });
    expect(rawFile(P, `${P}Ads_28-Sep-27-Dec-2026.xlsx`)).toEqual({ kind: 'ads', from: '2026-09-28', to: '2026-12-27' });
  });

  it('reads ads from every sheet, per campaign and day, once', () => {
    const listing = [['Date', 'Campaign ID', 'Campaign Name', 'Targeting Value', 'Impressions', 'Direct Quantities Sold', 'Indirect Quantities Sold', 'Direct Sales', 'Indirect Sales', 'Estimated Budget Consumed'],
      ['19-10-2026', 700964, 'CashewKrunch | ProductBooster', 'indian sweets', 214, 1, 0, 149, 0, 107], ['19-10-2026', 700964, 'CashewKrunch | ProductBooster', 'burfi', 100, 1, 1, 149, 51, 43], ['20-10-2026', 699092, 'MYSURPA', 'mysore pak', 120, 2, 0, 520, 0, 60]];
    const masthead = [['Report'], ['Date', 'Campaign ID', 'Campaign Name', 'Impressions', 'Unique Clicks', 'Estimated Budget Consumed'], ['20-10-2026', 1, 'Prime Banner', 5000, 40, 900]];
    const f = { file: rawFile(P, `${P}Ads_28-Sep-27-Dec-2026.xlsx`)!, sheets: [{ name: 'PRODUCT_LISTING', rows: listing }, { name: 'MASTHEAD', rows: masthead }, { name: 'Notes', rows: [['nothing here']] }] };
    const ads = blinkitAds([f, f]);
    expect(ads).toHaveLength(4);
    expect(ads.reduce((s, a) => s + a.spend, 0)).toBe(1110);
    const t = blinkitTabs({ sales: [file(`${P}Sales_19-20-Oct-2026.csv`, [sale('2026-10-19', '1', 'Chennai', '1.0', '100.0')])], inventory: null, ads: [f] });
    expect(t.daily.DB_AdsDaily).toEqual([['date', 'ad_type', 'impressions', 'clicks', 'spend', 'ad_sales', 'orders'],
      ['2026-10-19', 'Blinkit product listing', 314, 0, 150, 349, 3], ['2026-10-20', 'Blinkit masthead', 5000, 40, 900, 0, 0], ['2026-10-20', 'Blinkit product listing', 120, 0, 60, 520, 2]]);
    const camp = t.daily.KAM_Upload.find((r) => r[2] === 'Ads · CashewKrunch | ProductBooster');
    expect(camp).toEqual(['2026-10-19', 'Blinkit', 'Ads · CashewKrunch | ProductBooster', 'Blinkit ads: CashewKrunch | ProductBooster', 0, 0, 0, 150, 349, null]);
    // the product list is still only real products
    expect(t.replace.DB_Products).toHaveLength(2);
  });

  it('takes a day from the file that runs furthest, never twice, whatever the order', () => {
    const old = file(`${P}Sales_01-02-Dec-2026.csv`, [sale('2026-12-01', '1', 'Chennai', '1.0', '100.0'), sale('2026-12-02', '1', 'Chennai', '1.0', '100.0')]);
    const newer = file(`${P}Sales_01-03-Dec-2026.csv`, [sale('2026-12-01', '1', 'Chennai', '1.0', '100.0'), sale('2026-12-02', '1', 'Chennai', '4.0', '400.0'), sale('2026-12-03', '1', 'Chennai', '1.0', '100.0')]);
    for (const list of [[old, newer], [newer, old]]) expect(blinkitSales(list).reduce((s, r) => s + r.units, 0)).toBe(6);
    // a single day adds to it, and a file with headings alone takes nothing away
    const single = file(`${P}Sales_04-Dec-2026.csv`, [sale('2026-12-04', '1', 'Chennai', '2.0', '200.0')]);
    expect(blinkitSales([newer, single, file(`${P}Sales_01-05-Dec-2026.csv`, [])]).reduce((s, r) => s + r.units, 0)).toBe(8);
  });

  const parsed = {
    sales: [file(`${P}Sales_01-02-Dec-2026.csv`, [sale('2026-12-01', '1', 'Chennai', '2.0', '398.0'), sale('2026-12-01', '1', 'Goa', '1.0', '199.0'), sale('2026-12-02', '2', 'Goa', '1.0', '260.0')])],
    inventory: file(`${P}Inventory_03-Dec-2026.csv`, [
      { created_at: '2026-12-03', backend_facility_name: 'Chennai C5 - Feeder Warehouse', item_id: '1', item_name: 'Item 1', backend_inv_qty: '17', frontend_inv_qty: '31' },
      { created_at: '2026-12-03', backend_facility_name: 'Goa G2 - Feeder Warehouse', item_id: '1', item_name: 'Item 1', backend_inv_qty: '0', frontend_inv_qty: '2' },
      { created_at: '2026-12-03', backend_facility_name: 'Goa G2 - Feeder Warehouse', item_id: '3', item_name: 'Item 3', backend_inv_qty: '0', frontend_inv_qty: '0' }]),
  };

  it('uses the line value as it is (not times quantity), adds cities up and puts stock on the last day with sales', () => {
    const { daily, replace } = blinkitTabs(parsed);
    const rows = daily.KAM_Upload.slice(1);
    expect(rows.find((r) => r[0] === '2026-12-01')!.slice(1, 6)).toEqual(['Blinkit', '1', 'Item 1', 3, 597]);
    expect(rows.map((r) => r[0])).not.toContain('2026-12-03');
    expect(rows.filter((r) => r[0] === '2026-12-02').map((r) => [r[2], r[9]])).toEqual([['1', 50], ['2', null], ['3', 0]]);
    expect(replace.DB_CityDaily).toHaveLength(4);
    expect(replace.DB_FeederStock[1]).toEqual(['2026-12-03', 'Blinkit', '1', 'Item 1', 'Chennai C5', 17, 31]);
  });

  it('puts the last GRN day and the shelf life beside each stock line', () => {
    const tabs = { DB_FeederStock: [FEEDER_HEAD, ['2026-12-29', 'Blinkit', '10352043', 'Mysurpa', 'Chennai C5', 0, 82], ['2026-12-29', 'Blinkit', '10351740', 'Murukku', 'Goa G2', 0, 0]] };
    const received = new Map([[stockKey('10352043', 'Chennai C5 - Feeder Warehouse'), '2026-12-26']]);
    const out = withStockAge(tabs, received, shelfLife([{ item_id: '10352043', item_name: 'Mysurpa', shelf_life_days: '30 days' }, { item_id: '10351740', shelf_life_days: '' }, { 'Item ID': '7', 'Shelf life (days)': 45 }]));
    expect(out.DB_FeederStock[0]).toEqual([...FEEDER_HEAD, ...AGE_HEAD]);
    expect(out.DB_FeederStock[1].slice(-2)).toEqual(['2026-12-26', 30]);
    expect(out.DB_FeederStock[2].slice(-2)).toEqual([null, null]);
    expect(withStockAge(tabs, new Map(), new Map())).toBe(tabs);
    expect(stockKey('10352043.0', ' chennai c5 ')).toBe('10352043|chennai c5');
    expect(shelfLife([{ 'Item ID': '7', 'Shelf life (days)': 45 }]).get('7')).toBe(45);
    expect(shelfLife([{ item_id: '7', shelf_life_days: 12, days_from_grn: 11 }]).get('7')).toBe(11);
    expect(GRN_TO_EXPIRY.get('10352043')).toBe(11);
  });

  it('gives nothing when there are no files', () => {
    expect(blinkitTabs({ sales: [], inventory: null })).toEqual({ daily: {}, replace: {} });
    expect(withQuickCommerce('<body></body>', {})).toBe('<body></body>');
  });

  it('makes the page from another brand\'s with nothing of that brand left', () => {
    const base = `<html><head><title>Sahyapure Marketplace Dashboard</title></head><body><h1>Sahyapure Marketplace Dashboard</h1><img src="data:x" alt="Sahyapure"><script>const S=/*__SNAPSHOT__*/${JSON.stringify({ tabs: { DB_Meta: [['key', 'value'], ['brand', 'Sahyapure'], ['kam', 'Someone']], KAM_Upload: [['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'], ['2026-12-01', 'Flipkart', 'secret', 'secret', 9, 9, 9, 9, 9, 9]] } })}/*__END__*/;</script></body></html>`;
    const m = MARKET['shrikrishna-sweets'], { daily, replace } = blinkitTabs(parsed);
    const blank = blankPageFor(base, MARKET[m.layout!].label, { brand: m.label, kam: m.kam!, portals: m.platforms, source: 'x', logo: m.logo })!;
    const html = withQuickCommerce(buildPage(blank, [daily], '2026-12-03 10:00 IST', replace, m.platforms)!, replace);
    expect(html).not.toMatch(/Sahyapure|secret|Someone/);
    expect(html).toContain('Sales by city');
    expect(html).toContain('Stock by product and location');
    expect(html).not.toContain('Stock by feeder warehouse');
    expect(splitPage(html)!.tabs.KAM_Upload).toHaveLength(daily.KAM_Upload.length);
  });

  it('is shown to the Shrikrishna Sweets client only, with a logo for each platform', () => {
    expect(slugMatches('shrikrishna-sweets', clientNames({ name: 'Shrikrishna Sweets' }))).toBe(true);
    for (const name of ['Sahyapure', 'Snack Zero']) expect(slugMatches('shrikrishna-sweets', clientNames({ name }))).toBe(false);
    for (const p of MARKET['shrikrishna-sweets'].platforms) expect(platformLogo(p)).not.toBeNull();
  });
});
