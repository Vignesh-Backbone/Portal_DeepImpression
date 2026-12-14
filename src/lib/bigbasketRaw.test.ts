import { describe, expect, it } from 'vitest';
import { bbFile, bbSku, bigbasketTabs } from './bigbasketRaw';
import { mergeTabs } from './marketDashboard';

// Fulva's files of 14 Dec 2026, as Drive holds them
const daily = [['order_date', 'Sale Quantity', 'MRP Sales (SUM)'],
  ['2026-12-13 00:00:00', 5, 1293], ['2026-12-12 00:00:00', 5, 180], ['2026-12-11 00:00:00', 6, 2022.6], ['2026-12-10 00:00:00', 3, 951.3],
  ['2026-12-09 00:00:00', 5, 1397], ['2026-12-07 00:00:00', 3, 125.99], ['2026-12-06 00:00:00', 5, 486.6], ['2026-12-05 00:00:00', 4, 148],
  ['2026-12-04 00:00:00', 7, 1366.6], ['2026-12-03 00:00:00', 134, 16690.7], ['2026-12-02 00:00:00', 243, 26546.690000000002], ['2026-12-01 00:00:00', 228, 25736.9]];
const products = [['Product Performance'], ['SKU Name', 'SKU id', 'Top Category', 'Brand', 'MRP Sales', 'Sales Share %', 'Quantity Sold', 'Average SP'],
  ['Tender Coconut Halwa', '40,378,545', 'Snacks & Branded Foods', 'Fulva', '22,600.2', 0.15, 133, 169.93],
  ['Cashew Halwa', '40,378,546', 'Snacks & Branded Foods', 'Fulva', '19,141.6', 0.24, 123, 155.62],
  ['Honey Dry Fruit Halwa', '40,378,547', 'Snacks & Branded Foods', 'Fulva', '22,103.7', 0.22, 124, 178.26],
  ['Coco Bites', '40,378,548', 'Snacks & Branded Foods', 'Fulva', '4,020', 0.04, 140, 28.71],
  ['Coco Bites Signature Mini Pack', '40,378,549', 'Snacks & Branded Foods', 'Fulva', '9,079.88', 0.01, 128, 70.94]];
const stock = [['SKU overview — click any SKU to drill down'],
  ['Date range', 'Supplier name', 'SKU Code', 'Description', 'Opening balance', 'GRN qty', 'in transit qty', 'PRN qty', 'Cycle count Qty', 'Closing bal', 'Sales qty', 'Sales value'],
  ['month_to_date (2026-12-01 - 2026-12-12)', 'Calicut Cousins Private Limited', '40,378,546', 'Fulva cashew-halwa 200 g', 80, 60, 1, 0, 6, 134, 0, '₹0.00'],
  ['month_to_date (2026-12-01 - 2026-12-12)', 'Calicut Cousins Private Limited', '40,378,548', 'Fulva coco-bites 28 g', 500, 250, 0, 0, 5, 739, 4, '₹112.00']];

describe('BigBasket reports', () => {
  it('reads the kind and dates from the file name', () => {
    expect(bbFile('Fulva_BigBasket_', 'Fulva_BigBasket_Sales_DailyTrend_01-13Dec-2026.csv')).toEqual({ kind: 'daily', from: '2026-12-01', to: '2026-12-13' });
    expect(bbFile('Fulva_BigBasket_', 'Fulva_BigBasket_Sales_ProductPerformance_01-13Dec-2026.xlsx')).toEqual({ kind: 'products', from: '2026-12-01', to: '2026-12-13' });
    expect(bbFile('Fulva_BigBasket_', 'Fulva_BigBasket_SOR_Stock_MTD_01-12Dec-2026.xlsx')).toEqual({ kind: 'stock', from: '2026-12-01', to: '2026-12-12' });
    expect(bbFile('Fulva_BigBasket_', 'Fulva_BigBasket_Sales_DailyTrend_28Dec-02Jan-2027.csv')).toEqual({ kind: 'daily', from: '2026-12-28', to: '2027-01-02' });
    expect(bbFile('Fulva_BigBasket_', 'Fulva_Flipkart_Sales_01-13-Dec-2026.xlsx')).toBeNull();
    expect(bbSku('40,378,545')).toBe('40378545');
  });

  it('splits each day by the month’s product mix, keeping both files’ totals', () => {
    const f = (kind: 'daily' | 'products' | 'stock', to: string) => ({ kind, from: '2026-12-01', to });
    const t = bigbasketTabs({ daily: [{ file: f('daily', '2026-12-13'), grid: daily }], products: [{ file: f('products', '2026-12-13'), grid: products }], stock: { file: f('stock', '2026-12-12'), grid: stock } });
    const rows = t.KAM_Upload.slice(1);
    expect(t.KAM_Upload[0]).toEqual(['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units']);
    expect(rows.every((r) => r[1] === 'BigBasket')).toBe(true);
    const sum = (pred: (r: unknown[]) => boolean, i: number) => rows.filter(pred).reduce((s, r) => s + Number(r[i]), 0);
    expect(sum(() => true, 4)).toBe(648);                                           // both files: 648 units
    expect(sum(() => true, 5)).toBeCloseTo(76945.38, 0);
    expect(sum((r) => r[0] === '2026-12-02', 4)).toBe(243);                         // each day's total as in DailyTrend
    expect(sum((r) => r[0] === '2026-12-02', 5)).toBeCloseTo(26546.69, 1);
    expect(sum((r) => r[2] === '40378548', 4)).toBe(140);
    expect(sum((r) => r[2] === '40378545', 5)).toBeCloseTo(22600.2, 0);                           // each product's total as in ProductPerformance
    expect(rows.find((r) => r[0] === '2026-12-12' && r[2] === '40378548')?.[9]).toBe(739);   // closing stock on the stock file's day
    expect(rows.find((r) => r[0] === '2026-12-12' && r[2] === '40378546')?.[9]).toBe(134);
  });

  it('with no product file yet, keeps the day total on one line', () => {
    const t = bigbasketTabs({ daily: [{ file: { kind: 'daily', from: '2026-12-01', to: '2026-12-13' }, grid: daily }], products: [], stock: null });
    expect(t.KAM_Upload).toHaveLength(13);
    expect(t.KAM_Upload[1][2]).toBe('BigBasket · all products');
  });

  it('replaces the page’s BigBasket rows for those days and leaves the other platforms', () => {
    const head = ['date', 'portal', 'sku', 'product', 'units', 'revenue', 'orders', 'ad_spend', 'ad_sales', 'stock_units'];
    const base = { KAM_Upload: [head, ['2026-12-02', 'BigBasket', 'old', 'old', 9, 9, 0, 0, 0, null], ['2026-12-02', 'Flipkart', 'x', 'x', 1, 100, 1, 0, 0, null]] };
    const bb = { KAM_Upload: [head, ['2026-12-02', 'BigBasket', '40378545', 'Tender Coconut Halwa', 5, 800, 0, 0, 0, null]] };
    const out = mergeTabs(base, [bb]).KAM_Upload.slice(1);
    expect(out.map((r) => r[2]).sort()).toEqual(['40378545', 'x']);
  });
});
