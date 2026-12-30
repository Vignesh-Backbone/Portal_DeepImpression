import { describe, expect, it } from 'vitest';
import { COCOBLU, cocobluDays, cocobluFile, cocobluSales, cocobluTabs, openPoTab, vendorValues, type CocobluBook } from './cocobluRaw';

const P = 'Sales_Inv_Open PO_Salpido_';
const book = (day: string, sale: unknown[][], inv: Record<string, unknown>[] = [], po: Record<string, unknown>[] = []): CocobluBook => ({ day, sale, inv, po });
const HEAD = ['asin', 'merchant_brand_name', 'gl_product_group_desc', 'item_description'];

describe('cocobluFile', () => {
  it('reads the day from the name, also of a copy saved twice', () => {
    expect(cocobluFile(P, 'Sales_Inv_Open PO_Salpido_30-Dec-2026.xlsx')).toEqual({ day: '2026-12-30' });
    expect(cocobluFile(P, 'Sales_Inv_Open PO_Salpido_30-Oct-2026 (1).xlsx')).toEqual({ day: '2026-10-30' });
    expect(cocobluFile(P, 'Sales_Inv_Open PO_Boat_30-Dec-2026.xlsx')).toBeNull();
    expect(cocobluFile(P, 'Sales_Inv_Open PO_Salpido_notes.xlsx')).toBeNull();
  });
});

describe('cocobluSales', () => {
  it('takes a day from the workbook sent last and skips the total row and column', () => {
    const a = book('2026-12-03', [[...HEAD, '2026-12-01', '2026-12-02', 'Total'], ['B0AAAAAAA1', 'Salpido', 'x', 'Power bank', 3, 4, 7], ['-', '-', '-', 'Total', 3, 4, 7]]);
    const b = book('2026-12-04', [[...HEAD, '2026-12-01', '2026-12-02', '2026-12-03', 'Total'], ['B0AAAAAAA1', 'Salpido', 'x', null, 3, 5, null, 8], ['B0AAAAAAA2', 'Salpido', 'x', 'Cable', null, null, 2, 2]]);
    expect(cocobluSales([b, a])).toEqual([
      { date: '2026-12-01', asin: 'B0AAAAAAA1', units: 3 }, { date: '2026-12-02', asin: 'B0AAAAAAA1', units: 5 }, { date: '2026-12-03', asin: 'B0AAAAAAA2', units: 2 },
    ]);
  });
  it('a workbook with headings alone changes nothing', () => {
    const a = book('2026-12-03', [[...HEAD, '2026-12-01'], ['B0AAAAAAA1', 'Salpido', 'x', 'Power bank', 3]]);
    expect(cocobluSales([a, book('2026-12-04', [[...HEAD, '2026-12-01', '2026-12-02']])])).toEqual([{ date: '2026-12-01', asin: 'B0AAAAAAA1', units: 3 }]);
  });
});

describe('vendorValues', () => {
  it('keeps the Cocoblu rows aside as values and leaves the other rows in the files', () => {
    const head = ['date', 'portal', 'sku', 'revenue', 'units', 'orders', 'ad_spend', 'ad_sales', 'net_profit'];
    const { rest, values, names } = vendorValues([{ DB_SkuDaily: [head, ['2026-12-01', COCOBLU, 'B0AAAAAAA1', 1500, 3, '', 0, 0, ''], ['2026-12-01', 'Amazon.in', 'ADS-NOT-LINKED', 0, 0, 0, 50, 90, -50]],
      DB_Products: [['portal', 'sku', 'asin', 'product', 'category', 'cogs', 'category_source'], [COCOBLU, 'B0AAAAAAA1', 'B0AAAAAAA1', 'Power bank 10000', '', '', '']] }]);
    expect(values.get('2026-12-01|B0AAAAAAA1')).toEqual({ revenue: 1500, units: 3 });
    expect(names.get('B0AAAAAAA1')).toBe('Power bank 10000');
    expect(rest).toEqual([{ DB_SkuDaily: [head, ['2026-12-01', 'Amazon.in', 'ADS-NOT-LINKED', 0, 0, 0, 50, 90, -50]] }]);
  });
});

describe('units saved by the earlier daily run', () => {
  const KAM = ['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'];
  const b = book('2026-12-04', [[...HEAD, '2026-12-01', '2026-12-02', 'Total'], ['B0AAAAAAA1', 'Salpido', 'x', null, 3, null, 3]]);
  it('a workbook covers each day it has a column for, also a day with no sale', () => {
    expect([...cocobluDays([b, book('2026-12-05', [[...HEAD, '2026-12-03', 'Total']])])]).toEqual(['2026-12-01', '2026-12-02']);
  });
  it('are left out for the days the workbooks cover, so no day is counted twice', () => {
    const old = { KAM_Upload: [KAM, ['2026-12-01', COCOBLU, 'B0AAAAAAA1', 'Old name', 3, 0, 3, 0, 0, null], ['2026-11-30', COCOBLU, 'B0AAAAAAA1', 'Old name', 4, 0, 4, 0, 0, null], ['2026-12-01', 'Amazon.in', 'S1', 'Other', 2, 0, 2, 0, 0, null]] };
    const { rest } = vendorValues([old, { KAM_Upload: [KAM, ['2026-12-02', COCOBLU, 'B0AAAAAAA1', 'Old name', 9, 0, 9, 0, 0, null]] }], cocobluDays([b]));
    expect(rest).toEqual([{ KAM_Upload: [KAM, old.KAM_Upload[2], old.KAM_Upload[3]] }]);
    expect(vendorValues([old]).rest).toEqual([old]);
  });
});

describe('cocobluTabs', () => {
  const b = book('2026-12-04',
    [[...HEAD, '2026-12-01', '2026-12-02', '2026-12-03', 'Total'], ['B0AAAAAAA1', 'Salpido', 'x', null, 3, 6, 7, 16]],
    [{ inv_date: 46385, asin: 'B0AAAAAAA1', disposition: 'SELLABLE', subcategory_code_desc: '210 Batteries', qty: 20 }, { inv_date: 46385, asin: 'B0AAAAAAA1', disposition: 'SELLABLE', subcategory_code_desc: '210 Batteries', qty: 5 }, { inv_date: 46385, asin: 'B0AAAAAAA1', disposition: 'UNSELLABLE', qty: 9 }],
    [{ isbn: 'B0AAAAAAA1', item_name: 'Power bank', po_number: 'PO1', created_date: '2026-12-01', fc: 'BLR4', po_status: 'Confirmed', submitted: 50, confirmed: 50, recv: 10, cancelled: 0, 'Open PO': 40 },
      { isbn: 'B0AAAAAAA1', item_name: 'Power bank', po_number: 'PO0', created_date: '2026-11-20', fc: 'BLR4', po_status: 'Confirmed', submitted: 30, confirmed: 30, recv: 30, cancelled: 0, 'Open PO': 0 }]);
  const values = new Map([['2026-12-01|B0AAAAAAA1', { revenue: 1500, units: 3 }], ['2026-12-02|B0AAAAAAA1', { revenue: 2500, units: 5 }]]);
  const out = cocobluTabs([b], { values, poHead: ['portal', 'po_number', 'po_date', 'sku', 'product', 'ordered_qty', 'confirmed_qty', 'received_qty', 'open_qty', 'fc', 'status', 'appointment_date'] });

  it('units per day carry the vendor value where there is one, scaled to the workbook units', () => {
    expect(out.daily.KAM_Upload.slice(1)).toEqual([
      ['2026-12-01', COCOBLU, 'B0AAAAAAA1', 'Power bank', 3, 1500, 3, 0, 0, null],
      ['2026-12-02', COCOBLU, 'B0AAAAAAA1', 'Power bank', 6, 3000, 6, 0, 0, null],
      ['2026-12-03', COCOBLU, 'B0AAAAAAA1', 'Power bank', 7, 0, 7, 0, 0, null],
    ]);
    expect(out.lastDay).toBe('2026-12-03');
  });
  it('stock is the sellable units, with open purchase orders as on the way', () => {
    const inv = Object.fromEntries(out.replace.DB_Inventory[0].map((h, i) => [String(h), out.replace.DB_Inventory[1][i]]));
    expect(inv).toMatchObject({ portal: COCOBLU, sku: 'B0AAAAAAA1', total_stock: 25, inbound: 40, units_7d: 16, units_30d: 16, status: 'Replenish' });
    expect(out.replace.DB_Products[1].slice(0, 5)).toEqual([COCOBLU, 'B0AAAAAAA1', 'B0AAAAAAA1', 'Power bank', 'Batteries']);
  });
  it('open purchase orders go under the page headings, only those with something left', () => {
    expect(out.replace.DB_OpenPO).toEqual([expect.any(Array), [COCOBLU, 'PO1', '2026-12-01', 'B0AAAAAAA1', 'Power bank', 50, 50, 10, 40, 'BLR4', 'Confirmed', '2026-12-01']]);
  });
  it('without the page headings the purchase orders are left as the page has them', () => {
    expect(openPoTab(undefined, [])).toBeNull();
    expect(cocobluTabs([b]).replace.DB_OpenPO).toBeUndefined();
  });
});
