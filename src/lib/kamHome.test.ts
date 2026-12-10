import { describe, expect, it } from 'vitest';
import { buildBrand, mergeLines } from '@/lib/commandCentre';
import { clientNames, slugMatches } from '@/lib/commandCentreScope';
import { anomaliesOf, parseCsv, planFor, planRows, planSheetFor, planSignals, stockOf, walletAlerts, walletsOf, mergeWallets, sheetDay, sheetWallets, walletSheetRows, type PlanSheet } from '@/lib/kamHome';

const H = ['date', 'portal', 'sku', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit'];
const K = ['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'];
const d = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
/** 10 days of December: 10 units and 1,000 a day, ad spend 100 a day. */
const steady = (last = 10, lastRow?: unknown[]) => [H, ...Array.from({ length: last - 1 }, (_, i) => [d(i + 1), 'Amazon.in', 'A1', 1000, 10, 10, 100, 400, 50]), lastRow ?? [d(last), 'Amazon.in', 'A1', 1000, 10, 10, 100, 400, 50]];
const brand = (rows: unknown[][], kam?: unknown[][]) => buildBrand('fulva', [{ brand: 'fulva', kind: 'sales', runDate: d(11), tabs: { DB_SkuDaily: rows } }, ...(kam ? [{ brand: 'fulva', kind: 'kam', runDate: d(11), tabs: { KAM_Upload: kam } }] : [])], d(11), { kind: 'mtd' })!;
const sheet = (csv: string): PlanSheet => ({ id: 'abc', name: 'Plan_Fulva_2026-12', brand: 'Fulva', rows: planRows(csv) });
const CSV = 'Month,Platform,SKU,ASIN,Product,Plan Qty,Plan Value,Plan Ad Spend,Nov Qty (reference),Nov Value (reference),Nov Ad Spend (reference)\n';

describe('my brands', () => {
  it('adds up the sales row and the ads row a KAM upload gives for the same product and day', () => {
    const lines = mergeLines([{ brand: 'x', kind: 'kam', runDate: d(8), tabs: { KAM_Upload: [K, [d(7), 'Noon', 'P1', 'P1', 1, 68.25, 1, 0, 0, null], [d(7), 'Noon', 'P1', 'P1', 0, 0, 0, 3.5, 68.25, null]] } }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ revenue: 68.25, units: 1, adSpend: 3.5, adSales: 68.25 });
  });
  it('gives Arabgraph to the KAM of Exint & Kyont', () => {
    expect(slugMatches('arabgraph', clientNames({ name: 'Exint & Kyont' }))).toBe(true);
    expect(slugMatches('arabgraph', clientNames({ name: 'Fulva' }))).toBe(false);
  });
  it('reads a plan sheet, quoted cells included', () => {
    expect(parseCsv('a,"b,1"\n"say ""hi""",2\n')).toEqual([['a', 'b,1'], ['say "hi"', '2']]);
    const rows = planRows(`${CSV}2026-12,Amazon.in,A1,B0,"Halwa, 200g",100,"40,000",5000,32,50780,8833\n2026-12,Flipkart,F1,,X,,,,14,18926,0\n`);
    expect(rows[0]).toMatchObject({ platform: 'Amazon.in', qty: 100, value: 40000, adSpend: 5000, refValue: 50780 });
    expect(rows[1]).toMatchObject({ platform: 'Flipkart', qty: null, value: null });
    expect(planSheetFor('bsy-noni', [{ id: '1', name: 'Plan_BSY-NONI_2026-12', brand: 'BSY-NONI', rows: [] }])?.id).toBe('1');
  });
  it('says plan not entered, then behind and ahead of plan against how much of the month has gone', () => {
    const b = brand(steady());   // 10,000 in 10 of 31 days
    const empty = planFor(b, sheet(`${CSV}2026-12,Amazon.in,A1,B0,X,,,,300,30000,3000\n`), d(11));
    expect(empty.status).toBe('not_entered'); expect(empty.lastMonthValue).toBe(30000);
    expect(planSignals(b, empty)[0].title).toMatch(/not entered/);
    expect(planFor(b, null, d(11)).status).toBe('no_sheet');
    const behind = planFor(b, sheet(`${CSV}2026-12,Amazon.in,A1,B0,X,600,62000,3000,300,30000,3000\n`), d(11));
    expect(behind.share).toBeCloseTo(10000 / 62000); expect(behind.pace).toBeCloseTo(10 / 31); expect(behind.status).toBe('far_behind');
    expect(behind.projected).toBe(31000); expect(behind.neededPerDay).toBeCloseTo(52000 / 21);
    expect(planSignals(b, behind)[0].tone).toBe('bad');
    expect(planFor(b, sheet(`${CSV}2026-12,Amazon.in,A1,B0,X,,25000,,,,\n`), d(11)).status).toBe('ahead');
    expect(planFor(b, sheet(`${CSV}2026-12,Amazon.in,A1,B0,X,310,,,,,\n`), d(11))).toMatchObject({ by: 'qty', status: 'on_track' });
  });
  it('flags a day that falls far under the week before, ads that stop, and a platform with no new figures', () => {
    expect(anomaliesOf(brand(steady())).filter((s) => s.tone !== 'good')).toEqual([]);
    const rows = steady(10, [d(10), 'Amazon.in', 'A1', 200, 2, 2, 0, 0, 5]); rows[9] = [d(9), 'Amazon.in', 'A1', 1000, 10, 10, 0, 0, 5];   // no ad spend on the 9th and 10th
    const drop = anomaliesOf(brand(rows));
    expect(drop.map((s) => s.area).sort()).toEqual(['ads', 'sales']);
    expect(drop.find((s) => s.area === 'ads')!.title).toMatch(/No ad spend for two days/);
    expect(anomaliesOf(brand(steady(10, [d(10), 'Amazon.in', 'A1', 0, 0, 0, 0, 0, 0]))).filter((s) => s.area === 'sales')).toEqual([]);   // an empty latest day is not a fall
    const jump = anomaliesOf(brand(steady(10, [d(10), 'Amazon.in', 'A1', 1000, 10, 10, 450, 400, 5])));
    expect(jump.find((s) => s.area === 'ads')!.title).toMatch(/doubled/);
    expect(anomaliesOf(brand(steady(10, [d(10), 'Amazon.in', 'A1', 1000, 10, 10, 450, 2400, 5]))).filter((s) => s.area === 'ads' && s.tone !== 'good')).toEqual([]);   // spend doubled and so did the sales
    const stale = anomaliesOf(brand(steady(), [K, [d(4), 'Blinkit', 'B1', 'B1', 5, 500, 5, 0, 0, null]]));
    expect(stale.find((s) => s.area === 'data')).toMatchObject({ platform: 'Blinkit', title: 'No figures since 4 Dec' });
  });
  it('works out days of stock left', () => {
    const st = stockOf(brand(steady(), [K, [d(10), 'Flipkart', 'F1', 'Low one', 10, 1000, 10, 0, 0, 5], [d(10), 'Flipkart', 'F2', 'Out one', 3, 300, 3, 0, 0, 0], [d(10), 'Flipkart', 'F3', 'Fine one', 1, 100, 1, 0, 0, 5]]));
    expect(st.tracked).toBe(3); expect(st.out).toBe(1); expect(st.low).toBe(1); expect(st.lines.find((l) => l.sku === 'F1')?.reorder).toBe(15);   // F1: 5 in hand at 1 a day = 5 days; F3: 5 at 0.1 a day = 50 days
    expect(st.lines[0].sku).toBe('F2');
  });
  it('brings an ads balance forward and raises an alert when few days are left', () => {
    const b = brand(steady());   // 100 a day; average of the last 7 days = 100
    const none = walletsOf(b, [], d(11));
    expect(none).toHaveLength(1); expect(none[0].state).toBe('not_entered'); expect(none[0].avgDaily).toBeCloseTo(100);
    const row = { brand: 'fulva', platform: 'Amazon.in', balance: 1000, lowAt: null, noWallet: false, updatedDay: d(7), updatedByName: 'V' };
    const w = walletsOf(b, [row], d(11))[0];   // spent 300 on the 8th, 9th and 10th
    expect(w.estimated).toBe(700); expect(w.cover).toBeCloseTo(7); expect(w.state).toBe('ok');
    const low = walletsOf(b, [{ ...row, balance: 800 }], d(11));
    expect(low[0].state).toBe('low');
    expect(walletAlerts(low)[0]).toMatchObject({ kind: 'wallet', level: 'watch', brand: 'fulva', platform: 'Amazon.in' });
    expect(walletsOf(b, [{ ...row, balance: 500 }], d(11))[0].state).toBe('critical');
    expect(walletsOf(b, [{ ...row, balance: 5000, lowAt: 4800 }], d(11))[0].state).toBe('low');
    expect(walletsOf(b, [{ ...row, balance: null, noWallet: true }], d(11))[0].state).toBe('no_wallet');
    expect(walletAlerts(walletsOf(b, [row], d(11)))).toEqual([]);
  });
});

describe('ads wallet sheets', () => {
  const csv = 'Date (IST),Time,Platform,Account/Market,Wallet balance,Currency,Notes\n08-Dec-2026,09:00,Amazon,Amazon.in,"12,500.50",INR,\n2026-12-09,09:00,Amazon,Amazon.in,9000,INR,top up due\n,,,,,\n09/12/2026,10:00,Noon,UAE,400,AED,\n09/12/2026,10:00,Noon,KSA,700,SAR,';
  const rows = walletSheetRows(csv);
  it('reads the rows and the three ways a day is typed', () => {
    expect(rows.length).toBe(4); expect(rows[0]).toMatchObject({ day: '2026-12-08', balance: 12500.5, currency: 'INR' }); expect(rows[2].day).toBe('2026-12-09');
    expect(sheetDay('32/13/2026')).toBeNull(); expect(walletSheetRows('Date (IST),Time,Platform,Account/Market,Wallet balance,Currency,Notes')).toEqual([]);
  });
  const brands = [{ slug: 'fulva', platforms: ['Amazon.in', 'Amazon Vendor (1P)', 'Flipkart'] }, { slug: 'boat-uae', platforms: ['Noon UAE'] }, { slug: 'boat-ksa', platforms: ['Noon KSA'] }];
  const starts = (slug: string, name: string) => slug.replace(/-/g, '').startsWith(name);
  it('keeps the newest balance per platform and names the platform as the sales files do', () => {
    const w = sheetWallets([{ brand: 'Fulva', rows: rows.slice(0, 2) }], brands, starts);
    expect(w).toEqual([{ brand: 'fulva', platform: 'Amazon.in', balance: 9000, lowAt: null, noWallet: false, updatedDay: '2026-12-09', updatedByName: 'Ads wallet sheet' }]);
  });
  it('splits one company sheet across its brand files by market', () => {
    const w = sheetWallets([{ brand: 'boAt', rows: rows.slice(2) }], brands, starts);
    expect(w.map((r) => [r.brand, r.platform, r.balance])).toEqual([['boat-uae', 'Noon UAE', 400], ['boat-ksa', 'Noon KSA', 700]]);
  });
  it('lets the newer of typed and sheet win and keeps the typed minimum', () => {
    const typed = [{ brand: 'fulva', platform: 'Amazon.in', balance: 5000, lowAt: 2000, noWallet: false, updatedDay: '2026-12-08', updatedByName: 'KAM' }, { brand: 'fulva', platform: 'Flipkart', balance: 100, lowAt: null, noWallet: false, updatedDay: '2026-12-10', updatedByName: 'KAM' }];
    const sheet = [{ brand: 'fulva', platform: 'Amazon.in', balance: 9000, lowAt: null, noWallet: false, updatedDay: '2026-12-09', updatedByName: 'Ads wallet sheet' }, { brand: 'fulva', platform: 'Flipkart', balance: 50, lowAt: null, noWallet: false, updatedDay: '2026-12-09', updatedByName: 'Ads wallet sheet' }];
    const m = mergeWallets(typed, sheet);
    expect(m.find((r) => r.platform === 'Amazon.in')).toMatchObject({ balance: 9000, lowAt: 2000 }); expect(m.find((r) => r.platform === 'Flipkart')?.balance).toBe(100);
  });
});
