import { describe, expect, it } from 'vitest';
import { blinkitSales, blinkitTabs, withQuickCommerce, type BlinkitFile } from './blinkitRaw';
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
    expect(splitPage(html)!.tabs.KAM_Upload).toHaveLength(daily.KAM_Upload.length);
  });

  it('is shown to the Shrikrishna Sweets client only, with a logo for each platform', () => {
    expect(slugMatches('shrikrishna-sweets', clientNames({ name: 'Shrikrishna Sweets' }))).toBe(true);
    for (const name of ['Sahyapure', 'Snack Zero']) expect(slugMatches('shrikrishna-sweets', clientNames({ name }))).toBe(false);
    for (const p of MARKET['shrikrishna-sweets'].platforms) expect(platformLogo(p)).not.toBeNull();
  });
});
