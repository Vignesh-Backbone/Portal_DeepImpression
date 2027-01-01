import { describe, expect, it } from 'vitest';
import { blankPageFor, buildPage, deltaFile, lastDay, mergeTabs, metaOf, splitPage, stockTabs, withOtherPages, withPlatformBar, type Tabs } from './marketDashboard';
import { dashboardsFor } from './clientPortal/dashboards';

const SKU = ['date', 'sku', 'revenue'];
const KAM = ['date', 'portal', 'sku', 'product', 'units', 'revenue'];
const base: Tabs = {
  DB_Meta: [['key', 'value'], ['brand', 'Acme'], ['data_to', '2026-12-02'], ['period_to', '2026-12-02'], ['updated', 'old']],
  DB_SkuDaily: [SKU, ['2026-12-01', 'A', 10], ['2026-12-01', 'B', 5], ['2026-12-02', 'A', 7]],
  KAM_Upload: [KAM, ['2026-12-02', 'Flipkart', 'A', 'Thing "x" {', 1, 100], ['2026-12-02', 'Blinkit', 'A', 'Thing', 2, 50]],
  DB_Inventory: [['sku', 'stock'], ['A', 4]],
};
const page = (tabs: Tabs) => `<html><script>\nconst LIVE_URL = "https://script.google.com/macros/s/ABC/exec?brand=acme&token=SECRET_KEY_1";   // feed address incl. ?token=...  Empty = snapshot only.\nconst SNAPSHOT = /*__SNAPSHOT__*/${JSON.stringify({ tabs })};\nfunction go(){ return {a:1}; }</script></html>`;

describe('marketDashboard', () => {
  it('cuts the page around its data, even with braces and quotes inside the data', () => {
    const p = splitPage(page(base))!;
    expect(p.tabs.KAM_Upload[1][3]).toBe('Thing "x" {');
    expect(p.after.startsWith(';\nfunction go()')).toBe(true);
    expect(splitPage('<html>nothing here</html>')).toBeNull();
  });

  it('lays newer days over the page and leaves the other days and tabs alone', () => {
    const t = mergeTabs(base, [{ DB_SkuDaily: [SKU, ['2026-12-02', 'A', 9], ['2026-12-03', 'A', 3]] }]);
    expect(t.DB_SkuDaily.slice(1)).toEqual([['2026-12-01', 'A', 10], ['2026-12-01', 'B', 5], ['2026-12-02', 'A', 9], ['2026-12-03', 'A', 3]]);
    expect(t.DB_Inventory).toEqual(base.DB_Inventory);
    expect(lastDay(t)).toBe('2026-12-03');
  });

  it('a covered day is replaced whole: a product the newer file no longer has is dropped', () => {
    const t = mergeTabs(base, [{ DB_SkuDaily: [SKU, ['2026-12-01', 'A', 11]] }]);
    expect(t.DB_SkuDaily.slice(1)).toEqual([['2026-12-01', 'A', 11], ['2026-12-02', 'A', 7]]);
  });

  it('KAM uploads replace by day and portal, and two files for one day add up to one set of rows', () => {
    const t = mergeTabs(base, [
      { KAM_Upload: [KAM, ['2026-12-02', 'Flipkart', 'A', 'Thing', 3, 300]] },
      { KAM_Upload: [KAM, ['2026-12-02', 'Flipkart', 'FK-ADS', 'FK-ADS', 0, 0]] },
      { KAM_Upload: [KAM, ['2026-12-02', 'Flipkart', 'A', 'Thing', 4, 400]] },
    ]);
    expect(t.KAM_Upload.slice(1)).toEqual([['2026-12-02', 'Blinkit', 'A', 'Thing', 2, 50], ['2026-12-02', 'Flipkart', 'A', 'Thing', 4, 400], ['2026-12-02', 'Flipkart', 'FK-ADS', 'FK-ADS', 0, 0]]);
  });

  it('ignores a file laid out differently from the page, and fills a tab the page has empty', () => {
    expect(mergeTabs(base, [{ DB_SkuDaily: [['date', 'asin'], ['2026-12-05', 'X']] }]).DB_SkuDaily).toEqual(base.DB_SkuDaily);
    const t = mergeTabs({ ...base, DB_AdsDaily: [['date', 'spend']] }, [{ DB_AdsDaily: [['date', 'spend'], ['2026-12-03', 8]] }]);
    expect(t.DB_AdsDaily).toEqual([['date', 'spend'], ['2026-12-03', 8]]);
  });

  it('builds a page with the newest day, and without the feed address or its key', () => {
    const html = buildPage(page(base), [{ DB_SkuDaily: [SKU, ['2026-12-04', 'A', 1]] }], '2026-12-05 09:30 IST')!;
    expect(html).toContain('const LIVE_URL = "";   // feed address');
    expect(html).not.toMatch(/SECRET|script\.google/);
    const m = metaOf(splitPage(html)!.tabs);
    expect([m.data_to, m.period_to, m.updated, m.brand]).toEqual(['2026-12-04', '2026-12-04', '2026-12-05 09:30 IST', 'Acme']);
    expect(html.endsWith('function go(){ return {a:1}; }</script></html>')).toBe(true);
  });

  it('with no newer files the data is unchanged, and a page it cannot make safe is not sent', () => {
    const html = buildPage(page(base), [])!;
    expect(splitPage(html)!.tabs).toEqual(base);
    expect(buildPage(page(base).replace('const LIVE_URL = "', 'window.FEED = "'), [])).toBeNull();
    expect(buildPage('<html></html>', [])).toBeNull();
  });

  it('does not let a "<" in the data close the script', () => {
    const html = buildPage(page({ ...base, DB_Notes: [['note'], ['</script><b>']] }), [])!;
    expect(html).not.toContain('</script><b>');
    expect(splitPage(html)!.tabs.DB_Notes[1][0]).toBe('</script><b>');
  });

  it('takes only the brand\'s own daily files', () => {
    expect(deltaFile('salpido', 'salpido_delta_2026-12-08.json')).toEqual({ runDate: '2026-12-08' });
    expect(deltaFile('salpido', 'salpido-cocoblu_delta_2026-12-08.json')).toBeNull();
    expect(deltaFile('fulva', 'fulva_delta_2026-12-08_ads.json')).toEqual({ runDate: '2026-12-08' });
    expect(deltaFile('fulva', 'fulva_detail_2026-12-08_asin.json')).toBeNull();
  });

  it('lists the full dashboard for the brand\'s own client only', () => {
    expect(dashboardsFor(['fulva']).map((d) => d.key)).toEqual(['market-fulva']);
    // one page per country; India's four Amazon accounts are tiles on its one page
    expect(dashboardsFor(['salpido']).map((d) => d.key)).toEqual(['market-salpido-india', 'market-salpido-uae']);
    expect(dashboardsFor(['salpido']).map((d) => d.region)).toEqual(['India', 'UAE']);
    expect(dashboardsFor(['boat']).some((d) => d.key.startsWith('market-'))).toBe(false);
    expect(dashboardsFor(['nibit'])).toEqual([]);
  });
});

describe('a page for another country of the same brand', () => {
  const us = `<html><title>BSY NONI Marketplace Dashboard</title><h1>BSY NONI Marketplace Dashboard</h1><script>\nconst SNAPSHOT = /*__SNAPSHOT__*/${JSON.stringify({ tabs: { DB_Meta: [['key', 'value'], ['brand', 'BSY NONI'], ['currency', 'USD'], ['amazon_portal', 'Amazon.com'], ['cover_target', 20]], DB_SkuDaily: [['date', 'portal', 'sku', 'revenue'], ['2026-12-01', 'Amazon.com', 'A', 10]] } })};\nCUR = {INR: '₹', USD: '$', AED: 'AED '}[CURC] || (CURC + ' '); CURN = {INR: 'Indian rupees (₹)', USD: 'US dollars ($)', AED: 'UAE dirhams (AED)'}[CURC] || CURC;</script></html>`;
  const uk = blankPageFor(us, 'BSY Noni', { brand: 'BSY UK', kam: 'Shiva', portals: ['Amazon.co.uk'], source: 'Kwick Metrics (Amazon)', currency: 'GBP' })!;
  it('carries its own name, money and Amazon site, and none of the other country\'s figures', () => {
    const meta = metaOf(splitPage(uk)!.tabs);
    expect([meta.brand, meta.currency, meta.amazon_portal, meta.cover_target]).toEqual(['BSY UK', 'GBP', 'Amazon.co.uk', 20]);
    expect(uk).toContain('<h1>BSY UK Marketplace Dashboard');
    expect(splitPage(uk)!.tabs.DB_SkuDaily).toHaveLength(1);
  });
  it('names itself in the browser tab, however the other page worded its title', () => {
    const made = blankPageFor(us.replace(/<title>[^<]*<\/title>/, '<title>BSY Noni Dashboard</title>'), 'BSY Noni (US)', { brand: 'BSY UK', kam: '', portals: ['Amazon.co.uk'], source: 'x' })!;
    expect(made).toContain('<title>BSY UK Marketplace Dashboard</title>');
    expect(made).not.toContain('BSY Noni Dashboard');
  });
  it('shows pounds as £', () => { expect(uk).toContain("USD: '$', GBP: '£', AED: 'AED '}"); expect(uk).toContain("GBP: 'British pounds (£)'}"); });
  it('a page that keeps the money of the one it is made from says nothing new about it', () => {
    const same = blankPageFor(us, 'BSY Noni', { brand: 'Other', kam: '', portals: ['Blinkit'], source: 'x' })!;
    expect(metaOf(splitPage(same)!.tabs)).toMatchObject({ currency: 'USD', amazon_portal: '' });
  });
  it('lays its own daily figures over the empty page', () => {
    const out = buildPage(uk, [{ DB_SkuDaily: [['date', 'portal', 'sku', 'revenue'], ['2026-12-20', 'Amazon.co.uk', 'K', 30]] }], 'now', {}, ['Amazon.co.uk'])!;
    expect(splitPage(out)!.tabs.DB_SkuDaily).toEqual([['date', 'portal', 'sku', 'revenue'], ['2026-12-20', 'Amazon.co.uk', 'K', 30]]);
    expect(metaOf(splitPage(out)!.tabs).data_to).toBe('2026-12-20');
  });
});

describe('stockTabs', () => {
  const row = (o: Partial<Parameters<typeof stockTabs>[1][number]>) => ({ sku: 'S', asin: 'B0', name: 'Thing', active: true, price: 10, available: 0, transfer: 0, inbound: 0, fbm: 0, units: [0, 0, 0, 0], ...o });
  const status = (o: Parameters<typeof row>[0]) => stockTabs('Amazon.in', [row(o)]).DB_Inventory[1]?.[13];
  it('names every product, and lists the ones with stock or sales', () => {
    const t = stockTabs('Amazon.in', [row({ sku: 'A', available: 60, units: [30, 0, 0, 0] }), row({ sku: 'OLD', active: false })]);
    expect(t.DB_Products.slice(1).map((r) => r[1])).toEqual(['A', 'OLD']);
    expect(t.DB_Inventory.slice(1).map((r) => r[1])).toEqual(['A']);
    expect(t.DB_Inventory[1].slice(8, 14)).toEqual([60, '', 30, 1, 60, 'Healthy']);
  });
  it('uses the page\'s own words for the state of each product', () => {
    expect(status({ units: [30, 0, 0, 0] })).toBe('Out of stock');
    expect(status({ available: 10, units: [30, 0, 0, 0] })).toBe('Replenish');
    expect(status({ available: 10 })).toBe('No sales in 30 days');
    expect(status({ available: 200, units: [30, 0, 0, 0] })).toBe('Slow moving');
  });
  it('asks for enough to reach the cover target, less what is on the way', () => expect(stockTabs('Amazon.in', [row({ available: 5, inbound: 5, units: [30, 0, 0, 0] })]).DB_Inventory[1][14]).toBe(10));
});

describe('withOtherPages', () => {
  const page = withPlatformBar('<html><head></head><body><h1>BSY Noni Marketplace Dashboard</h1></body></html>', ['Amazon.com'], ['Amazon.com']);
  it('adds a tile for each of the client\'s other marketplace pages, after the page\'s own platform bar', () => {
    const out = withOtherPages(page, 'BSY Noni', [
      { label: 'BSY India', platform: 'Amazon.in', href: '/api/client/dashboard/market-bsy-india?as=c1' },
      { label: 'BSY UK', platform: 'Amazon.co.uk', href: '/api/client/dashboard/market-bsy-uk?as=c1' },
    ]);
    expect(out).toContain('"href":"/api/client/dashboard/market-bsy-india?as=c1"');
    expect(out).toContain('"label":"BSY UK"');
    expect(out).toContain('/platform-logos/amazon-in.webp');
    expect(out.indexOf('bb-go')).toBeGreaterThan(0);
    // its script runs after the one that builds the bar
    expect(out.lastIndexOf('var P=')).toBeGreaterThan(out.lastIndexOf('var C='));
    expect(out.match(/<\/body>/g)).toHaveLength(1);
  });
  it('leaves a page with no other pages as it is, and keeps markup out of the names', () => {
    expect(withOtherPages(page, 'BSY Noni', [])).toBe(page);
    expect(withOtherPages(page, 'A</script>', [{ label: '<b>', platform: 'X', href: '/x' }])).not.toContain('A</script>');
  });
});

describe('a page for several accounts of one marketplace', () => {
  const html = '<html><head></head><body><h1>Salpido India Marketplace Dashboard</h1></body></html>';
  const page = withPlatformBar(html, ['Amazon.in', 'Amazon (Cocoblu)'], ['Amazon.in'], { captions: { 'Amazon.in': 'Seller Central' }, accounts: true });
  it('calls its tiles accounts and totals them under "All accounts"', () => {
    expect(page).toContain('All accounts<small>');
    expect(page).toContain("' account'+");
    expect(page).not.toContain('All platforms');
  });
  it('names the seller account under its logo, and keeps the usual word for the others', () => {
    expect(page).toContain('"name":"Amazon.in","logo":"/platform-logos/amazon-in.webp","caption":"Seller Central"');
    expect(page).toContain('"name":"Amazon (Cocoblu)","logo":"/platform-logos/amazon-in.webp","caption":"Cocoblu"');
  });
  it('other pages still say platforms', () => { expect(withPlatformBar(html, ['Amazon.in'], [])).toContain('All platforms<small>'); });
});

describe('a page made from another brand\'s names itself in the browser tab', () => {
  it('however the other page worded its title', () => {
    const from = '<html><head><title>Salpido Cocoblu Dashboard</title></head><body><h1>Salpido (Cocoblu) Marketplace Dashboard</h1><script>const D=/*__SNAPSHOT__*/{"tabs":{"DB_Meta":[["key","value"]],"DB_SkuDaily":[["date","portal","sku"],["2026-12-01","Amazon.in","A"]]}};</script></body></html>';
    const made = blankPageFor(from, 'Salpido (Cocoblu)', { brand: 'Salpido India', kam: 'Keerthi', portals: ['Amazon.in'], source: 'x' })!;
    expect(made).toContain('<title>Salpido India Marketplace Dashboard</title>');
    expect(made).toContain('<h1>Salpido India Marketplace Dashboard');
    expect(made).not.toContain('Cocoblu Dashboard');
  });
});

describe('private pages (HAMMER)', () => {
  const VINEETH = 'cmx9vaffz0000qt851pq2qa1v', PREJITH = 'cmxfm3hf80001iz2wm4l2cweo', ANJU = 'c493nlazeaubf233ra73l5a5o';
  it('opens only for the people it names', async () => {
    const { mayOpenPrivate, privatePagesFor } = await import('@/lib/marketDashboard');
    expect(mayOpenPrivate('hammer', VINEETH)).toBe(true);
    expect(mayOpenPrivate('hammer', PREJITH)).toBe(true);
    expect(mayOpenPrivate('hammer', ANJU)).toBe(false);
    expect(mayOpenPrivate('hammer', null)).toBe(false);
    expect(mayOpenPrivate('sahyapure', VINEETH)).toBe(false);   // not a private page: it has no address here
    expect(privatePagesFor(PREJITH)).toEqual([{ slug: 'hammer', label: 'HAMMER', href: '/api/brand-dashboard/hammer' }]);
    expect(privatePagesFor(ANJU)).toEqual([]);
  });
  it('is in no list of brands, even for someone who sees every brand', async () => {
    const { isPrivateBrand } = await import('@/lib/marketDashboard');
    const { canSee } = await import('@/lib/commandCentreScope');
    const { dashboardsFor, sellsOnPos } = await import('@/lib/clientPortal/dashboards');
    expect(isPrivateBrand('hammer')).toBe(true);
    expect(isPrivateBrand('hammer-flipkart')).toBe(true);
    expect(isPrivateBrand('hammerhead')).toBe(false);
    expect(isPrivateBrand('sahyapure')).toBe(false);
    expect(canSee({ all: true }, 'hammer')).toBe(false);
    expect(canSee({ all: false, names: ['hammer'] }, 'hammer')).toBe(false);
    expect(canSee({ all: true }, 'sahyapure')).toBe(true);
    expect(dashboardsFor(['hammer'])).toEqual([]);   // a client that shares the name does not get the page
    expect(sellsOnPos(['hammer'])).toBe(false);
  });
  it('has a tile for each platform, with a logo', async () => {
    const { MARKET, platformLogo } = await import('@/lib/marketDashboard');
    expect(MARKET.hammer.blinkit).toBe('Hammer_Blinkit_');
    expect(MARKET.hammer.zepto).toBe('Hammer_Zepto_');
    expect(MARKET.hammer.platforms).toEqual(['Amazon Vendor (1P)', 'Flipkart', 'Blinkit', 'Zepto', 'Swiggy Instamart']);
    for (const p of MARKET.hammer.platforms) expect(platformLogo(p)?.logo).toMatch(/^\/platform-logos\/.+\.webp$/);
  });
});
