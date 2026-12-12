import { describe, expect, it } from 'vitest';
import { adsDays, cleanSku, dayOf, flipkartTabs, listings, rawFile, salesDays } from './flipkartRaw';
import { blankPageFor, buildPage, MARKET, platformLogo, splitPage, withBrandLogo, type Tabs } from './marketDashboard';

const P = 'Sahyapure_Flipkart_';

describe('flipkartRaw', () => {
  it('reads the kind and days from the file name', () => {
    expect(rawFile(P, 'Sahyapure_Flipkart_Ads_10-Dec-2026.csv')).toEqual({ kind: 'ads', from: '2026-12-10', to: '2026-12-10' });
    expect(rawFile(P, 'Sahyapure_Flipkart_Sales_06-07-Dec-2026.xlsx')).toEqual({ kind: 'sales', from: '2026-12-06', to: '2026-12-07' });
    expect(rawFile(P, 'Sahyapure_Flipkart_Sales_30-Nov-02-Dec-2026.xlsx')).toEqual({ kind: 'sales', from: '2026-11-30', to: '2026-12-02' });
    expect(rawFile(P, 'Sahyapure_Flipkart_Sales_30-Dec-02-Jan-2027.xlsx')).toEqual({ kind: 'sales', from: '2026-12-30', to: '2027-01-02' });
    expect(rawFile(P, 'Sahyapure_Flipkart_Inventory_11-Dec-2026.xls')).toEqual({ kind: 'inventory', from: '2026-12-11', to: '2026-12-11' });
    expect(rawFile(P, 'Sahyapure – Ads Wallet Balance')).toBeNull();
    expect(rawFile(P, 'Fulva_Flipkart_Ads_10-Dec-2026.csv')).toBeNull();
  });

  it('reads dates as Flipkart writes them', () => {
    expect(dayOf('2026-12-04 10:20:11')).toBe('2026-12-04');
    expect(dayOf('04-12-2026')).toBe('2026-12-04');
    expect(dayOf('Dec 04, 2026')).toBe('2026-12-04');
    expect(dayOf('10 Dec \'26 - Till budget ends')).toBe('2026-12-10');
    expect(dayOf(46360)).toBe('2026-12-04');
    expect(cleanSku('"""SKU:Darktoffee20ml"""')).toBe('Darktoffee20ml');
  });

  it('adds sales and takes away returns and cancellations, per day and SKU', () => {
    const d = salesDays([
      { 'Order ID': 'O1', SKU: '"""SKU:A"""', 'Product Title/Description': 'Oil', 'Event Type': 'Sale', 'Order Date': '2026-12-04 09:00', 'Item Quantity': 2, 'Final Invoice Amount (Price after discount+Shipping Charges)': 1200 },
      { 'Order ID': 'O2', SKU: 'A', 'Event Type': 'Sale', 'Order Date': '2026-12-04 11:00', 'Item Quantity': 1, 'Final Invoice Amount (Price after discount+Shipping Charges)': 600 },
      { 'Order ID': 'O1', SKU: 'A', 'Event Type': 'Return', 'Order Date': '2026-12-04 09:00', 'Item Quantity': 1, 'Final Invoice Amount (Price after discount+Shipping Charges)': -600 },
      { 'Order ID': 'O3', SKU: 'B', 'Event Type': 'Cancellation', 'Order Date': '2026-12-05', 'Item Quantity': 1, 'Final Invoice Amount (Price after discount+Shipping Charges)': 300 },
    ]);
    expect(d.find((x) => x.sku === 'A')).toMatchObject({ date: '2026-12-04', units: 2, revenue: 1200, orders: 2, product: 'Oil' });
    expect(d.find((x) => x.sku === 'B')).toMatchObject({ date: '2026-12-05', units: -1, revenue: -300, orders: 0 });
  });

  it('turns the day\'s campaigns into ad lines and one day total', () => {
    const a = adsDays('2026-12-10', [
      { 'Campaign Name': 'PLA_Oil', 'Ad spends': 275, Views: 19023, Clicks: 43, 'Total Units sold': 0, 'Total Revenue': 0 },
      { 'Campaign Name': 'PLA_Ghee', 'Ad spends': '720', Views: 17445, Clicks: 109, 'Total Units sold': 4, 'Total Revenue': '838' },
    ]);
    expect(a.days.map((d) => [d.sku, d.ad_spend, d.ad_sales])).toEqual([['Ads · PLA_Oil', 275, 0], ['Ads · PLA_Ghee', 720, 838]]);
    expect(a.total).toEqual(['2026-12-10', 'Flipkart PLA', 36468, 152, 995, 838, 4]);
  });

  it('reads the listings file (its explanation row is left out by the caller)', () => {
    const l = listings([{ 'Product Title': 'Coconut Oil 1L', 'Seller SKU Id': 'SP_1L', 'Sub-category': 'edible_oil', 'Flipkart Serial Number': 'EDO1', 'Listing Status': 'ACTIVE', 'Your Selling Price': 632, 'Fulfillment By': 'Seller', 'System Stock count': 47 }]);
    expect(l).toEqual([{ sku: 'SP_1L', fsn: 'EDO1', product: 'Coconut Oil 1L', category: 'edible_oil', price: 632, stock: 47, active: true, byFlipkart: false }]);
  });

  it('builds the dashboard tabs: one row per day and SKU, stock from the newest listings', () => {
    const sale = (id: string, day: string, q: number) => ({ 'Order ID': id, SKU: 'SP_1L', 'Event Type': 'Sale', 'Order Date': day, 'Item Quantity': q, 'Final Invoice Amount (Price after discount+Shipping Charges)': 600 * q });
    const t = flipkartTabs({
      sales: [
        { file: { kind: 'sales', from: '2026-12-04', to: '2026-12-05' }, rows: [sale('O1', '2026-12-04', 1)] },
        // a later file for the 5th replaces the 5th only
        { file: { kind: 'sales', from: '2026-12-05', to: '2026-12-06' }, rows: [sale('O2', '2026-12-05', 2)] },
      ],
      ads: [{ file: { kind: 'ads', from: '2026-12-05', to: '2026-12-05' }, rows: [{ 'Campaign Name': 'PLA_Oil', 'Ad spends': 100, 'Total Revenue': 600 }] }],
      inventory: { file: { kind: 'inventory', from: '2026-12-06', to: '2026-12-06' }, rows: [{ 'Product Title': 'Coconut Oil 1L', 'Seller SKU Id': 'SP_1L', 'System Stock count': 10, 'Fulfillment By': 'Seller' }] },
    });
    expect(t.daily.KAM_Upload.slice(1)).toEqual([
      ['2026-12-04', 'Flipkart', 'SP_1L', 'Coconut Oil 1L', 1, 600, 1, 0, 0, null],
      ['2026-12-05', 'Flipkart', 'Ads · PLA_Oil', 'Flipkart ads: PLA_Oil', 0, 0, 0, 100, 600, null],
      ['2026-12-05', 'Flipkart', 'SP_1L', 'Coconut Oil 1L', 2, 1200, 1, 0, 0, null],
      ['2026-12-06', 'Flipkart', 'SP_1L', 'Coconut Oil 1L', 0, 0, 0, 0, 0, 10],
    ]);
    expect(t.daily.DB_AdsDaily.slice(1)).toEqual([['2026-12-05', 'Flipkart PLA', 0, 0, 100, 600, 0]]);
    expect(t.replace.DB_Inventory).toBeUndefined();
    const inv = t.stock[1];
    expect([inv[1], inv[8], inv[9], inv[12], inv[13]]).toEqual(['SP_1L', 10, 3, 23, 'Healthy']); // 3 sold in 7 days: 23 days of stock
    expect(t.replace.DB_Products[1]).toEqual(['Flipkart', 'SP_1L', '', 'Coconut Oil 1L', 'Other', null, 'flipkart_listing']);
  });
});

describe('a new brand\'s page', () => {
  const tabs: Tabs = {
    DB_Meta: [['key', 'value'], ['brand', 'Fregor'], ['kam', 'Veeresh'], ['currency', 'INR'], ['portals', 'Amazon.in,Flipkart'], ['amazon_portal', 'Amazon.in']],
    DB_SkuDaily: [['date', 'portal', 'sku', 'revenue'], ['2026-12-01', 'Amazon.in', 'X', 10]],
    KAM_Upload: [['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units']],
  };
  const html = `<title>Fregor Marketplace Dashboard</title><h1>Fregor Marketplace Dashboard</h1><div class="plats"><img src="a.png" alt="Amazon.in"><img src="f.png" alt="Flipkart"></div><img src="data:image/svg+xml;base64,AAA" alt="Fregor"><script>const LIVE_URL = "";\nconst SNAPSHOT = /*__SNAPSHOT__*/${JSON.stringify({ tabs })};</script>`;

  it('keeps the page and empties its figures, with the new brand\'s name, logo and details', () => {
    const out = blankPageFor(html, 'Fregor', { brand: 'Sahyapure', kam: 'Veeresh', portals: ['Flipkart'], source: 'Flipkart seller reports', logo: 'data:image/png;base64,BBB' })!;
    expect(out).toContain('<title>Sahyapure Marketplace Dashboard</title>');
    expect(out).toContain('<img src="data:image/png;base64,BBB" alt="Sahyapure"');
    expect(out).not.toContain('Fregor');
    expect(out).toContain('alt="Flipkart"');
    expect(out).not.toContain('alt="Amazon.in"');
    const p = splitPage(out)!;
    expect(p.tabs.DB_SkuDaily).toEqual([['date', 'portal', 'sku', 'revenue']]);
    expect(Object.fromEntries(p.tabs.DB_Meta.slice(1))).toMatchObject({ brand: 'Sahyapure', portals: 'Flipkart', amazon_portal: '', currency: 'INR' });
  });

  it('then takes the Flipkart figures and stock when served', () => {
    const blank = blankPageFor(html, 'Fregor', { brand: 'Sahyapure', kam: 'Veeresh', portals: ['Flipkart'], source: 'x' })!;
    const fk = flipkartTabs({ sales: [], ads: [{ file: { kind: 'ads', from: '2026-12-10', to: '2026-12-10' }, rows: [{ 'Campaign Name': 'PLA', 'Ad spends': 50 }] }], inventory: null });
    const p = splitPage(buildPage(blank, [fk.daily], '2026-12-11 09:00 IST', fk.replace)!)!;
    expect(p.tabs.KAM_Upload.slice(1)).toEqual([['2026-12-10', 'Flipkart', 'Ads · PLA', 'Flipkart ads: PLA', 0, 0, 0, 50, 0, null]]);
    expect(Object.fromEntries(p.tabs.DB_Meta.slice(1))).toMatchObject({ data_to: '2026-12-10', updated: '2026-12-11 09:00 IST' });
  });

  it('Raretail is no longer served; Sahyapure is, from its Flipkart reports', () => {
    expect(Object.hasOwn(MARKET, 'raretail')).toBe(false);
    expect(MARKET.sahyapure.flipkart).toBe('Sahyapure_Flipkart_');
  });
});

describe('platform logos and brand logo', () => {
  const tabs: Tabs = {
    DB_Meta: [['key', 'value'], ['brand', 'Acme'], ['portals', 'Flipkart']],
    KAM_Upload: [['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'], ['2026-12-10', 'Flipkart', 'A', 'A', 1, 10, 1, 0, 0, null]],
  };
  const html = `<html><head></head><body><h1>Acme Marketplace Dashboard</h1><script>const LIVE_URL = "";\nconst S = /*__SNAPSHOT__*/${JSON.stringify({ tabs })};</script></body></html>`;

  it('lists every platform of the brand, marks the ones without figures, and adds the clickable bar', () => {
    const out = buildPage(html, [], undefined, {}, ['Amazon.in', 'Flipkart', 'Blinkit'])!;
    expect(Object.fromEntries(splitPage(out)!.tabs.DB_Meta.slice(1)).portals).toBe('Amazon.in,Flipkart,Blinkit');
    const cfg = JSON.parse(/var C=(\[.*?\]);/.exec(out)![1]);
    expect(cfg.map((p: { name: string; live: boolean; logo?: string }) => [p.name, p.live, p.logo])).toEqual([
      ['Amazon.in', false, '/platform-logos/amazon-in.webp'], ['Flipkart', true, '/platform-logos/flipkart.webp'], ['Blinkit', false, '/platform-logos/blinkit.webp'],
    ]);
    expect(out.indexOf('bb-plats')).toBeLessThan(out.indexOf('</body>'));
    expect(out).toContain('.bb-plat{');
  });

  it('pages saved without platforms are left as they were', () => {
    expect(buildPage(html, [])).not.toContain('bb-plats');
  });

  it('names the client logo only when it is a plain https or site address', () => {
    expect(withBrandLogo(html, '/client-logos/acme.webp')).toContain('<meta name="bb-brand-logo" content="/client-logos/acme.webp"></head>');
    expect(withBrandLogo(html, 'javascript:alert(1)')).toBe(html);
    expect(withBrandLogo(html, '/x" onerror="y')).toBe(html);
    expect(withBrandLogo(html, null)).toBe(html);
  });

  it('every brand has its platforms, each with a logo', () => {
    for (const m of Object.values(MARKET)) for (const p of m.platforms) expect(platformLogo(p), p).not.toBeNull();
    expect(MARKET.sahyapure.platforms).toEqual(['Amazon.in', 'Flipkart', 'Blinkit']);
  });
});

describe('a brand on Amazon and Flipkart', () => {
  it('keeps both platforms\' rows for the same day', () => {
    const H = ['date', 'ad_type', 'impressions', 'clicks', 'spend', 'ad_sales', 'orders'];
    const S = ['date', 'portal', 'sku', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit'];
    const html = `<script>const S = /*__SNAPSHOT__*/${JSON.stringify({ tabs: { DB_Meta: [['key', 'value']], DB_AdsDaily: [H], DB_SkuDaily: [S] } })};</script>`;
    const amazon: Tabs = { DB_AdsDaily: [H, ['2026-12-10', 'SP', 100, 5, 50, 120, 2]], DB_SkuDaily: [S, ['2026-12-10', 'Amazon.in', 'A1', 300, 2, 2, 50, 120, 40]] };
    const flipkart: Tabs = { DB_AdsDaily: [H, ['2026-12-10', 'Flipkart PLA', 900, 30, 400, 700, 5]] };
    const tabs = splitPage(buildPage(html, [amazon, flipkart], undefined, {}, ['Amazon.in', 'Flipkart'])!)!.tabs;
    expect(tabs.DB_AdsDaily.slice(1).map((r) => r[1])).toEqual(['SP', 'Flipkart PLA']);
    expect(tabs.DB_SkuDaily).toHaveLength(2);
  });
});

describe('widenToCells', () => {
  it('reads rows below a sheet size that stops at the heading row (Flipkart sales report)', async () => {
    const XLSX = await import('xlsx');
    const { widenToCells } = await import('@/lib/flipkartRaw');
    const ws = XLSX.utils.aoa_to_sheet([['SKU', 'Item Quantity'], ['A', 1], ['B', 2]]);
    ws['!ref'] = 'A1:B1';
    expect(XLSX.utils.sheet_to_json(ws)).toHaveLength(0);
    widenToCells(ws);
    expect(ws['!ref']).toBe('A1:B3');
    expect(XLSX.utils.sheet_to_json(ws)).toHaveLength(2);
  });
  it('leaves a correct size alone', async () => {
    const XLSX = await import('xlsx');
    const { widenToCells } = await import('@/lib/flipkartRaw');
    const ws = XLSX.utils.aoa_to_sheet([['SKU'], ['A']]);
    ws['!ref'] = 'A1:C5';
    widenToCells(ws);
    expect(ws['!ref']).toBe('A1:C5');
  });
});

describe('overlapping sales files', () => {
  const sale = (item: string, date: string, ev = 'Sale') => ({ 'Order ID': `OD${item}`, 'Order Item ID': item, SKU: 'SKU:A', 'Event Type': ev, 'Event Sub Type': ev, 'Order Date': date, 'Item Quantity': 1, 'Final Invoice Amount (Price after discount+Shipping Charges)': 100 });
  it('subtracts a return once, from the day it was ordered, without wiping that day\'s sales', async () => {
    const { flipkartTabs } = await import('@/lib/flipkartRaw');
    const f = (from: string, to: string) => ({ kind: 'sales' as const, from, to });
    const out = flipkartTabs({
      sales: [
        { file: f('2026-11-01', '2026-11-27'), rows: [sale('1', '2026-11-24'), sale('2', '2026-11-24'), sale('3', '2026-11-24')] },
        { file: f('2026-12-01', '2026-12-02'), rows: [sale('1', '2026-11-24', 'Return'), sale('9', '2026-12-01')] },
        { file: f('2026-12-02', '2026-12-03'), rows: [sale('1', '2026-11-24', 'Return')] },
      ],
      ads: [], inventory: null,
    });
    const day = (d: string) => out.daily.KAM_Upload!.filter((r) => r[0] === d).reduce((s, r) => s + Number(r[4]), 0);
    expect(day('2026-11-24')).toBe(2);
    expect(day('2026-12-01')).toBe(1);
  });
});
