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
    expect(replace.DB_FeederStock[1]).toEqual(['2026-12-03', 'Blinkit', '1', 'Item 1', 'Chennai C5', 17, 31, null]);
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

describe("Blinkit's order export and Stock On Hand workbook (HAMMER)", () => {
  const HEAD = 'Order Id,Order Date,Item Id,Product Name,Brand Name,UPC,Variant Description,"Mapping on consumer app (L0, L1, L2)",Business Category,Expansion Level,Supply City,Supply State,Supply State GST,Customer City,Customer State,Order Status,HSN Code,IGST(%),CGST(%),SGST(%),CESS(%),Quantity,MRP (Rs),Selling Price (Rs),IGST Value,CGST Value,SGST Value,CESS Value,Total Tax,Total Gross Bill Amount';
  const line = (order: number, day: string, item: number, name: string, city: string, qty: number, bill: number, status = 'DELIVERED') =>
    `${order},${day},${item},${name},Hammer,890,x,"Electronics -> Audio, and more -> Speakers",Electronics - Speakers,L4,Mumbai,Maharashtra,27A,${city},Maharashtra,${status},8518,0.0,9.0,9.0,0.0,${qty},3499,${bill / qty},0,1,1,0,2,${bill}`;
  it('knows an order export by its first line', async () => {
    const { isOrderExport } = await import('./blinkitRaw');
    expect(isOrderExport(HEAD)).toBe(true);
    expect(isOrderExport('date,item_id,item_name,city_name,qty_sold,mrp')).toBe(false);
  });
  it('sums orders per day, product and city, on what was billed, and keeps only the largest cities by name', async () => {
    const { orderExportRows, blinkitTabs, OTHER_CITIES } = await import('./blinkitRaw');
    const csv = [HEAD, line(1, '2026-12-16', 10, 'Drop Speaker', 'Mumbai', 1, 549), line(2, '2026-12-16', 10, 'Drop Speaker', 'Mumbai', 2, 1098), line(3, '2026-12-16', 10, 'Drop Speaker', 'Pune', 1, 549),
      line(4, '2026-12-17', 11, '"Hub, USB C"', 'Nashik', 1, 999), line(5, '2026-12-17', 11, '"Hub, USB C"', 'Mumbai', 1, 999, 'CANCELLED'), ''].join('\r\n');
    const rows = orderExportRows(csv, 2);
    expect(rows).toEqual([
      { date: '2026-12-16', item_id: '10', item_name: 'Drop Speaker', category: 'Electronics - Speakers', city_name: 'Mumbai', qty_sold: 3, mrp_value: expect.any(Number), mrp: 1647 },
      { date: '2026-12-16', item_id: '10', item_name: 'Drop Speaker', category: 'Electronics - Speakers', city_name: OTHER_CITIES, qty_sold: 1, mrp_value: expect.any(Number), mrp: 549 },
      { date: '2026-12-17', item_id: '11', item_name: 'Hub, USB C', category: 'Electronics - Speakers', city_name: 'Nashik', qty_sold: 1, mrp_value: expect.any(Number), mrp: 999 },
    ]);
    const tabs = blinkitTabs({ sales: [{ file: { kind: 'sales', from: '2026-12-01', to: '2026-12-31' }, rows }], inventory: null });
    expect(tabs.daily.KAM_Upload.slice(1).map((r) => [r[0], r[2], r[4], r[5]])).toEqual([['2026-12-16', '10', 4, 2196], ['2026-12-17', '11', 1, 999]]);
  });
  it('reads the Stock On Hand workbook from the line that names its columns', async () => {
    const { stockOnHandRows } = await import('./blinkitRaw');
    const rows = stockOnHandRows([['This sheet was generated at 2027-01-01 13:13:03'], ['Product details', null], ['Item ID', 'Item Name', 'Brand Name', 'UPC', 'UoM', 'Warehouse Facility ID', 'Warehouse Facility Name', 'Net scheduled inventory', 'Incoming scheduled inventory', 'Recalled inventory', 'Total sellable', 'Warehouse', 'In-between', 'Darkstore'],
      [10225181, 'Bash Max', 'Hammer', '890', '1 unit', 43, 'Hyderabad H2', 0, 0, 0, 60, 20, 5, 35]]);
    expect(rows).toEqual([{ item_id: '10225181', item_name: 'Bash Max', backend_facility_name: 'Hyderabad H2', backend_inv_qty: 25, frontend_inv_qty: 35, created_at: '2027-01-01' }]);
    expect(stockOnHandRows([['item_id', 'backend_inv_qty']])).toEqual([]);
  });
  it('reads a month-only file name as the whole month', async () => {
    const { rawFile } = await import('./flipkartRaw');
    expect(rawFile('Hammer_Blinkit_', 'Hammer_Blinkit_Sales_Dec-2026.csv')).toEqual({ kind: 'sales', from: '2026-12-01', to: '2026-12-31' });
    expect(rawFile('Hammer_Blinkit_', 'Hammer_Blinkit_Sales_Feb-2027.csv')).toEqual({ kind: 'sales', from: '2027-02-01', to: '2027-02-28' });
    expect(rawFile('Hammer_Blinkit_', 'Hammer_Blinkit_Inventory_SOH_01-Jan-2027.xlsx')).toEqual({ kind: 'inventory', from: '2027-01-01', to: '2027-01-01' });
  });
});

describe('Zepto reports (HAMMER)', () => {
  const sales = [
    { Date: '31-10-2026', 'SKU Number': 'aaa-1', 'SKU Name': 'Hammer Cable 1.0 PIECE', EAN: '8906168980791', 'SKU Category': 'Electronics', 'SKU Sub Category': 'Cables', City: 'Gurugram', 'Sales (Qty) - Units': '4', MRP: '999', 'Gross Merchandise Value': '3996' },
    { Date: '31-10-2026', 'SKU Number': 'aaa-1', 'SKU Name': 'Hammer Cable 1.0 PIECE', EAN: '8906168980791', 'SKU Category': 'Electronics', 'SKU Sub Category': 'Cables', City: 'GURUGRAM', 'Sales (Qty) - Units': '1', MRP: '999', 'Gross Merchandise Value': '999' },
    { Date: '01-11-2026', 'SKU Number': 'bbb-2', 'SKU Name': 'Hammer Speaker 1.0 PIECE', EAN: '', 'SKU Category': 'Electronics', 'SKU Sub Category': 'Speakers', City: 'Chennai', 'Sales (Qty) - Units': '2', MRP: '2499', 'Gross Merchandise Value': '4998' },
  ];
  const stock = [
    { City: 'TIRUPPUR', 'SKU Name': 'Hammer Cable 1.0 PIECE', 'SKU Code': 'aaa-1', EAN: '8906168980791', Units: '4' },
    { City: 'Meerut', 'SKU Name': 'Hammer Cable 1.0 PIECE', 'SKU Code': 'aaa-1', EAN: '8906168980791', Units: '17' },
  ];
  it('tells the two reports apart', async () => {
    const { isZeptoSales, isZeptoStock } = await import('./blinkitRaw');
    expect(isZeptoSales(sales)).toBe(true); expect(isZeptoStock(sales)).toBe(false);
    expect(isZeptoStock(stock)).toBe(true); expect(isZeptoSales(stock)).toBe(false);
    expect(isZeptoSales([{ date: '2026-12-01', item_id: '1', qty_sold: 2 }])).toBe(false);
  });
  it('reads sales per day, product and city at MRP, with the EAN as the product id', async () => {
    const { zeptoSalesRows } = await import('./blinkitRaw');
    const rows = zeptoSalesRows(sales);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ date: '2026-10-31', item_id: '8906168980791', item_name: 'Hammer Cable', category: 'Cables', city_name: 'Gurugram', qty_sold: 5, mrp: 4995, mrp_value: 4995 });
    expect(rows[1]).toMatchObject({ date: '2026-11-01', item_id: 'bbb-2', qty_sold: 2, mrp: 4998 }); // no EAN: Zepto's own code
  });
  it('reads stock per product and city, and shows it as Zepto on the page', async () => {
    const { zeptoStockRows, zeptoSalesRows, blinkitTabs, joinTabs } = await import('./blinkitRaw');
    const inv = zeptoStockRows(stock);
    expect(inv.map((r) => [r.backend_facility_name, r.frontend_inv_qty])).toEqual([['Tiruppur', 4], ['Meerut', 17]]);
    const file = { kind: 'sales' as const, from: '2026-10-01', to: '2026-11-30' };
    const z = blinkitTabs({ sales: [{ file, rows: zeptoSalesRows(sales) }], inventory: { file: { kind: 'inventory', from: '2027-01-01', to: '2027-01-01' }, rows: inv } }, 'Zepto');
    expect(z.daily.KAM_Upload.slice(1).every((r) => r[1] === 'Zepto')).toBe(true);
    expect(z.replace.DB_FeederStock.slice(1).map((r) => [r[1], r[4], r[6]])).toEqual([['Zepto', 'Tiruppur', 4], ['Zepto', 'Meerut', 17]]);
    const both = joinTabs({ KAM_Upload: [z.daily.KAM_Upload[0], ['2026-10-31', 'Blinkit', '1', 'x', 1, 10, 0, 0, 0, null]] }, z.daily);
    expect(both.KAM_Upload).toHaveLength(1 + 1 + (z.daily.KAM_Upload.length - 1));
    expect(joinTabs({}, z.daily).KAM_Upload).toBe(z.daily.KAM_Upload);
  });
  it('can value a Blinkit order export at MRP, so it adds up with Zepto', async () => {
    const { orderExportRows } = await import('./blinkitRaw');
    const csv = 'Order Id,Order Date,Item Id,Product Name,Business Category,Customer City,Order Status,Quantity,MRP (Rs),Selling Price (Rs),Total Gross Bill Amount\n1,2026-12-16 10:00:00,55,Pods,Audio,Delhi,DELIVERED,2,999,300,600\n';
    expect(orderExportRows(csv)[0].mrp).toBe(600);
    expect(orderExportRows(csv, 30, 'mrp')[0].mrp).toBe(1998);
  });
});

describe('invoice prices (HAMMER on Zepto)', () => {
  const sales = [
    { Date: '31-10-2026', 'SKU Number': 'aaa-1', 'SKU Name': 'Cable 1.0 PIECE', EAN: '8906168980791', 'SKU Sub Category': 'Cables', City: 'Gurugram', 'Sales (Qty) - Units': '4', MRP: '999', 'Gross Merchandise Value': '3996' },
    { Date: '31-10-2026', 'SKU Number': 'bbb-2', 'SKU Name': 'Speaker 1.0 PIECE', EAN: '8906168980937', 'SKU Sub Category': 'Speakers', City: 'Chennai', 'Sales (Qty) - Units': '2', MRP: '2499', 'Gross Merchandise Value': '4998' },
  ];
  it('reads the list by EAN or SKU code and leaves out lines with no price', async () => {
    const { invoicePrices } = await import('./blinkitRaw');
    const p = invoicePrices([{ EAN: 8906168980791, 'SKU Code': 'aaa-1', 'Invoice price': '₹ 1,250.50' }, { EAN: '8906168980937', 'SKU Code': 'bbb-2', 'Invoice price': null }, { EAN: '', 'SKU Code': 'ccc-3', 'Invoice Price (Rs)': 80 }]);
    expect(p.get('8906168980791')).toBe(1250.5); expect(p.get('aaa-1')).toBe(1250.5);
    expect(p.has('8906168980937')).toBe(false);
    expect(p.get('ccc-3')).toBe(80);
  });
  it('values Zepto sales at the invoice price and keeps the MRP value beside it', async () => {
    const { invoicePrices, zeptoSalesRows, zeptoUnpriced, blinkitTabs } = await import('./blinkitRaw');
    const prices = invoicePrices([{ EAN: '8906168980791', 'Invoice price': 300 }]);
    const rows = zeptoSalesRows(sales, 30, prices);
    expect(rows.map((r) => [r.item_id, r.mrp, r.mrp_value])).toEqual([['8906168980791', 1200, 3996], ['8906168980937', 0, 4998]]); // no price: nothing
    expect(zeptoUnpriced(sales, prices)).toBe(1);
    expect(zeptoSalesRows(sales).map((r) => [r.mrp, r.mrp_value])).toEqual([[3996, 3996], [4998, 4998]]); // no list: MRP value
    expect(zeptoSalesRows(sales, 30, new Map()).map((r) => r.mrp)).toEqual([3996, 4998]); // an empty list changes nothing
    const t = blinkitTabs({ sales: [{ file: { kind: 'sales', from: '2026-10-01', to: '2026-10-31' }, rows }], inventory: null }, 'Zepto');
    expect(t.replace.DB_CityDaily[0]).toEqual(['date', 'portal', 'sku', 'city', 'units', 'revenue', 'mrp']);
    expect(t.replace.DB_CityDaily[1]).toEqual(['2026-10-31', 'Zepto', '8906168980791', 'Gurugram', 4, 1200, 3996]);
  });
  it('keeps the MRP value of a Blinkit order export beside the billed value', async () => {
    const { orderExportRows } = await import('./blinkitRaw');
    const csv = 'Order Id,Order Date,Item Id,Product Name,Business Category,Customer City,Order Status,Quantity,MRP (Rs),Selling Price (Rs),Total Gross Bill Amount\n1,2026-12-16 10:00:00,55,Pods,Audio,Delhi,DELIVERED,2,999,300,600\n';
    expect(orderExportRows(csv)[0]).toMatchObject({ mrp: 600, mrp_value: 1998 });
  });
  it('adds the MRP table to the page only when there is an MRP value', async () => {
    const { withQuickCommerce } = await import('./blinkitRaw');
    expect(withQuickCommerce('<body></body>', { DB_CityDaily: [['date', 'portal', 'sku', 'city', 'units', 'revenue', 'mrp']] }, 'Sales', 'a <b> note')).toContain('a \\u003cb> note');
  });
});


describe('stock by product and location', () => {
  it('knows what sold at each location in the last 30 days', async () => {
    const { zeptoStockRows, zeptoSalesRows, blinkitTabs, stockOnHandRows } = await import('./blinkitRaw');
    const z = (date: string, city: string, units: number) => ({ Date: date, 'SKU Number': 'a', 'SKU Name': 'Cable 1.0 PIECE', EAN: '111', 'SKU Category': 'E', 'SKU Sub Category': 'Cables', City: city, 'Sales (Qty) - Units': units, MRP: 100, 'Gross Merchandise Value': units * 100 });
    // one city is kept by name (keep = 1: Hapur, which sold most), the other is shown with "Other cities" but still counts for its own stock
    const sales = zeptoSalesRows([z('01-12-2026', 'PUNE', 9), z('20-12-2026', 'PUNE', 1), z('20-12-2026', 'Hapur', 4), z('01-11-2026', 'Hapur', 50)], 1);
    const inv = zeptoStockRows([{ City: 'Hapur', 'SKU Name': 'Cable 1.0 PIECE', 'SKU Code': 'a', EAN: '111', Units: 6 }, { City: 'PUNE', 'SKU Name': 'Cable', 'SKU Code': 'a', EAN: '111', Units: 2 }, { City: 'Agra', 'SKU Name': 'Cable', 'SKU Code': 'a', EAN: '111', Units: 3 }]);
    const t = blinkitTabs({ sales: [{ file: { kind: 'sales', from: '2026-11-01', to: '2026-12-20' }, rows: sales }], inventory: { file: { kind: 'inventory', from: '2027-01-01', to: '2027-01-01' }, rows: inv } }, 'Zepto');
    expect(t.replace.DB_FeederStock[0]).toEqual(FEEDER_HEAD);
    // 30 days to the last day with sales (21 Nov to 20 Dec): the sale of 1 Nov is too old; Agra sold nothing
    expect(t.replace.DB_FeederStock.slice(1).map((r) => [r[4], r[6], r[7]])).toEqual([['Hapur', 6, 4], ['Pune', 2, 10], ['Agra', 3, 0]]);
    expect(t.replace.DB_CityDaily.slice(1).map((r) => r[3]).sort()).toEqual(['Hapur', 'Hapur', 'Other cities', 'Other cities']);   // Pune sold less, so it is shown with the others
    // Blinkit's Stock On Hand workbook carries its own figure
    const soh = stockOnHandRows([['This sheet was generated at 2027-01-01 13:13:03'], [], ['Item ID', 'Item Name', 'Warehouse Facility Name', 'Warehouse', 'In-between', 'Darkstore', 'Last 30 days'], [7, 'Speaker', 'Pune P3', 5, 1, 20, 33]]);
    expect(soh[0]).toMatchObject({ backend_inv_qty: 6, frontend_inv_qty: 20, sold_30d: 33 });
    expect(blinkitTabs({ sales: [], inventory: { file: { kind: 'inventory', from: '2027-01-01', to: '2027-01-01' }, rows: soh } }).replace.DB_FeederStock[1]).toEqual(['2027-01-01', 'Blinkit', '7', 'Speaker', 'Pune P3', 6, 20, 33]);
  });

  it('draws the grid, the list and the filters', async () => {
    const { STOCK_GRID_JS } = await import('./stockGridJs');
    expect(STOCK_GRID_JS).not.toMatch(/<\/script/i);
    const el = new Map<string, Record<string, unknown>>(), get = (id: string) => { if (!el.has(id)) el.set(id, { id, style: {}, dataset: {}, innerHTML: '', textContent: '', value: '' }); return el.get(id)!; };
    let listed: Record<string, unknown>[] = [];
    const feed = [
      { date: '2027-01-01', portal: 'Blinkit', sku: '1', product: 'Cable <b>', warehouse: 'Pune P3', backend: 4, frontend: 60, sold30: 30 },    // 64 / 1 a day: healthy
      { date: '2027-01-01', portal: 'Blinkit', sku: '1', product: 'Cable <b>', warehouse: 'Goa G2', backend: 9, frontend: 0, sold30: 3 },      // in the warehouse only
      { date: '2027-01-01', portal: 'Blinkit', sku: '1', product: 'Cable <b>', warehouse: 'Agra A1', backend: 0, frontend: 0, sold30: 12 },    // out of stock
      { date: '2027-01-01', portal: 'Blinkit', sku: '1', product: 'Cable <b>', warehouse: 'Kochi K1', backend: 0, frontend: 0, sold30: 0 },    // not stocked
      { date: '2027-01-01', portal: 'Zepto', sku: '9', product: 'Speaker', warehouse: 'Hapur', backend: 0, frontend: 5, sold30: 60 },          // 2.5 days: low
      { date: '2027-01-01', portal: 'Zepto', sku: '9', product: 'Speaker', warehouse: 'Meerut', backend: 0, frontend: 5, sold30: 0 },          // no sales
    ];
    const run = new Function('document', 'n', 'num', 'table', 'csv', 'dfull', 'META', 'feed', `${STOCK_GRID_JS}; var card=stockCard(); SFdraw=function(){drawStock(feed,function(){return true;});}; SFdraw(); return {card:card,SF:SF,draw:SFdraw};`);
    const out = run({ getElementById: get }, (v: unknown) => Number(v) || 0, (v: unknown) => String(v), (_id: string, _c: unknown, rows: Record<string, unknown>[]) => { listed = rows; return rows; }, () => undefined, (d: string) => d, { brand: 'HAMMER' }, feed);
    expect(out.card).toContain('Stock by product and location');
    const grid = () => String(get('sfGrid').innerHTML);
    expect(get('sfChips').innerHTML).toMatch(/Out of stock · 1.*Low: under 7 days · 1.*In warehouse only · 1.*No sales in 30 days · 1.*Healthy · 1/);
    expect(grid()).toContain('Cable &lt;b&gt;');
    expect(grid()).not.toContain('Cable <b>');
    expect(grid()).toMatch(/Blinkit[\s\S]*1 product[\s\S]*4 locations[\s\S]*Zepto[\s\S]*2 locations/);
    expect(grid()).toContain('3 days of cover');
    expect(grid().split('Zepto')[1]).not.toContain('Feeder');   // Zepto has no feeder warehouse figure
    expect(String(get('tFeedHint').textContent)).toBe('Stock on 2027-01-01 (does not follow the dates) · 2 products · 6 locations');
    out.SF.status = 'out'; out.draw();
    expect(grid()).toContain('Agra A1');
    expect(grid()).not.toContain('Pune P3');
    expect(grid()).toContain('1 of 3');   // still the product's own count: in dark stores at 1 of the 3 locations that stock or sold it
    out.SF.status = 'all'; out.SF.view = 'list'; out.draw();
    expect(listed.map((r) => r.status)).toEqual(['Healthy', 'In warehouse only', 'Out of stock', 'Low: under 7 days', 'No sales in 30 days']);   // "not stocked" is left out
    out.SF.q = 'hap'; out.draw();
    expect(listed.map((r) => r.warehouse)).toEqual(['Hapur']);
  });
});
