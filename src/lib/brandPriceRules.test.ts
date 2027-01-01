import { describe, expect, it } from 'vitest';
import { cleanChanges, costId, masterPlatform, masterRows, priceList } from './brandPriceRules';

const zepto = { name: 'Hammer_Zepto_Invoice_Price.xlsx', sheets: [{ name: 'Price master', rows: [
  ['EAN', 'SKU Code', 'SKU Name', 'Category', 'MRP', 'Units sold Oct-Dec 2026', 'Invoice price (per unit)', 'COGS (per unit, optional)', 'Invoice price without GST'],
  ['8906168980814', 'abc', 'Cable Blue', 'Cables', 999, 26158, 156, null, 132.2],
  [8906168980630, 'def', 'Earbuds Black', 'Audio', 5499, 15, null, null, null],
  ['8906168980647.0', 'ghi', 'Earbuds White', 'Audio', 5499, 19, '', 90, null],
  [null, null, null, null, null, null, null, null, null],
] }] };
const blinkit = { name: 'Hammer_Blinkit_Invoice_Price.xlsx', sheets: [{ name: 'Price master', rows: [
  ['Item ID', 'UPC / EAN', 'Product Name', 'Category', 'MRP', 'GST %', 'Units sold', 'Average billed price to customer', 'Invoice price (per unit)', 'COGS (per unit, optional)'],
  [10229990, '8906168981132', 'Lightning Cable', 'Cables', 999, 18, 47998, 391.2, null, null],
] }] };

describe('a brand price master', () => {
  it('knows its platform from the file name', () => {
    expect(masterPlatform('Hammer_', 'Hammer_Zepto_Invoice_Price.xlsx')).toBe('Zepto');
    expect(masterPlatform('Hammer_', 'Hammer_Swiggy_Instamart_Invoice-Price (1).xlsx')).toBe('Swiggy Instamart');
    expect(masterPlatform('Hammer_', 'Hammer_Zepto_Sales_Dec-2026.csv')).toBeNull();
    expect(masterPlatform('Hammer_', 'Boat_Zepto_Invoice_Price.xlsx')).toBeNull();
  });

  it('reads products by the id the dashboard uses, and only the invoice price as the price', () => {
    const z = masterRows('Zepto', zepto);
    expect(z.map((r) => r.sku)).toEqual(['8906168980814', '8906168980630', '8906168980647']);
    expect(z[0]).toMatchObject({ product: 'Cable Blue', mrp: 999, units: 26158, filePrice: 156, cogs: null });
    expect(z[2]).toMatchObject({ filePrice: null, cogs: 90 });
    // Blinkit's id is the item id; its average billed price is not an invoice price
    expect(masterRows('Blinkit', blinkit)[0]).toMatchObject({ sku: '10229990', code: '8906168981132', filePrice: null });
  });

  it('puts what was typed beside the file, never over a price from the invoices', () => {
    const list = priceList([{ platform: 'Zepto', book: zepto }, { platform: 'Blinkit', book: blinkit }], [
      { platform: 'zepto', sku: '8906168980630', invoicePrice: 310, cogs: 200, byName: 'Asha (brand login)', updatedAt: '2027-01-02T05:00:00Z' },
      { platform: 'Zepto', sku: '8906168980814', invoicePrice: 1, cogs: 70, byName: 'Asha', updatedAt: '2027-01-02T05:00:00Z' },
    ]);
    const of = (sku: string) => list.find((r) => r.sku === sku)!;
    expect(of('8906168980630')).toMatchObject({ enteredPrice: 310, cogs: 200, by: 'Asha (brand login)' });
    expect(of('8906168980814')).toMatchObject({ filePrice: 156, enteredPrice: null, cogs: 70 });
    // within a platform: products still without a price come first
    expect(list.filter((r) => r.platform === 'Zepto').map((r) => r.sku)).toEqual(['8906168980647', '8906168980814', '8906168980630']);
    expect(costId('hammer', 'Zepto', 'ABC')).toBe('hammer|zepto|abc');
  });
});

describe('prices sent to save', () => {
  const list = priceList([{ platform: 'Zepto', book: zepto }], []);
  it('keeps sensible amounts for products on the list', () => {
    expect(cleanChanges({ items: [{ platform: 'zepto', sku: '8906168980630', invoicePrice: '310.456', cogs: null }, { platform: 'Zepto', sku: '8906168980814', cogs: 70 }, { platform: 'Zepto', sku: '8906168980647' }] }, list))
      .toEqual({ ok: [{ platform: 'Zepto', sku: '8906168980630', invoicePrice: 310.46, cogs: null }, { platform: 'Zepto', sku: '8906168980814', cogs: 70 }], error: null });
  });
  it('refuses the rest', () => {
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: '8906168980814', invoicePrice: 100 }] }, list).error).toMatch(/already has an invoice price/);
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: 'nope', cogs: 5 }] }, list).error).toMatch(/not on the list/);
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: '8906168980630', invoicePrice: -4 }] }, list).error).toMatch(/above 0/);
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: '8906168980630', invoicePrice: 'abc' }] }, list).error).toMatch(/above 0/);
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: '8906168980630', chargePct: 100 }] }, list).error).toMatch(/between 0 and 100/);
    expect(cleanChanges({ items: [{ platform: 'Zepto', sku: '8906168980814', chargePct: 0 }, { platform: 'Zepto', sku: '8906168980630', chargePct: '' }] }, list).ok).toEqual([{ platform: 'Zepto', sku: '8906168980814', chargePct: 0 }, { platform: 'Zepto', sku: '8906168980630', chargePct: null }]);
    expect(cleanChanges({ items: [] }, list).error).toBe('Nothing to save.');
    expect(cleanChanges(null, list).error).toBe('Nothing to save.');
    expect(cleanChanges({ items: Array.from({ length: 501 }, () => ({})) }, list).error).toMatch(/Too many/);
  });
});
