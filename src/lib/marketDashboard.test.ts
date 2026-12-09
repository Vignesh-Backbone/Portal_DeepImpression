import { describe, expect, it } from 'vitest';
import { buildPage, deltaFile, lastDay, mergeTabs, metaOf, splitPage, type Tabs } from './marketDashboard';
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
    expect(dashboardsFor(['salpido']).map((d) => d.key)).toEqual(['market-salpido-cocoblu', 'market-salpido-uae']);
    expect(dashboardsFor(['boat']).some((d) => d.key.startsWith('market-'))).toBe(false);
    expect(dashboardsFor(['nibit'])).toEqual([]);
  });
});
