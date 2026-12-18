import { describe, expect, it } from 'vitest';
import { checkLines, issuesIn, orderMoney, parsePasted, payoutFor, stageOf, unitPrices, addDays, marginFor, termsFor, DEFAULT_PARTNERS, type MasterProduct } from './math';
import { readWorkbook } from './importMaster';

const terms = { rkMargin: 0.35, commissionPct: 0.05, commissionBase: 'EX', ixdPerUnit: 5, ixdUpfront: true, defaultGst: 0.18 };

describe('unit prices', () => {
  it('matches the master sheet: SP 1,000 at 18% GST', () => {
    const u = unitPrices(1000, 0.18, terms);
    expect(u.partnerIncl).toBe(650);
    expect(u.partnerEx).toBe(550.85);
    expect(u.commission).toBe(27.54);
    expect(u.brandEx).toBe(518.31); // 550.85 - 27.54 - 5 IXD upfront
    expect(u.brandIncl).toBe(611.6);
  });
  it('matches the compiled master when IXD is not taken off (Farmkin Kimia, SP 336.75 at 5%)', () => {
    const u = unitPrices(336.75, 0.05, { ...terms, ixdUpfront: false });
    expect(u.partnerIncl).toBe(218.89);
    expect(u.brandEx).toBe(198.04);
  });
  it('charges commission on the GST-inclusive value when asked', () => {
    const u = unitPrices(1000, 0.18, { ...terms, commissionBase: 'INCL', ixdUpfront: false });
    expect(u.commission).toBe(32.5);
    expect(u.brandEx).toBe(523.31);
  });
  it('uses each brand own commission (Lil Hug 12%)', () => {
    expect(unitPrices(349, 0.05, { ...terms, commissionPct: 0.12 }).brandEx).toBe(185.12);
  });
});

const master: MasterProduct[] = [
  { id: 'p1', sku: 'SAHYA1LA2GCG', asin: 'B0HVPP573C', name: 'Ghee 1L', sellingPrice: 2099, gstRate: 0.05, active: true },
  { id: 'p2', sku: 'SAHYA500MLA2GCG', asin: 'B0HVPG1WNL', name: 'Ghee 500ml', sellingPrice: 1099, gstRate: 0.05, active: true },
];

describe('price check', () => {
  it('passes a PO at the master price and fails a wrong one', () => {
    const lines = checkLines([{ sku: 'sahya1la2gcg', qty: 10, price: 1364.35 }, { asin: 'B0HVPG1WNL', qty: 5, price: 700 }], master, terms, false);
    expect(lines[0].issue).toBeNull();
    expect(lines[0].productId).toBe('p1');
    expect(lines[1].issue).toMatch(/700\.00 vs master 714\.35/);
    expect(issuesIn(lines)).toBe(1);
  });
  it('converts a PO that shows prices before GST', () => {
    const [l] = checkLines([{ sku: 'SAHYA1LA2GCG', qty: 1, price: 1299.38 }], master, terms, true);
    expect(l.poPrice).toBe(1364.35);
    expect(l.issue).toBeNull();
  });
  it('holds an SKU that is not in the master', () => {
    const [l] = checkLines([{ sku: 'NOPE', qty: 1, price: 10 }], master, terms, false);
    expect(l.productId).toBeNull();
    expect(l.issue).toMatch(/Not in the master/);
  });
});

describe('money and payouts', () => {
  const lines = checkLines([{ sku: 'SAHYA1LA2GCG', qty: 10, price: 1364.35 }], master, terms, false);
  it('splits a part payment in proportion', () => {
    const m = orderMoney(lines, [], []);
    expect(m.partnerValue).toBe(13643.5);
    const half = payoutFor(m.partnerValue / 2, m.partnerValue, m.brandValue, 0);
    expect(half).toBeCloseTo(m.brandValue / 2, 1);
    expect(payoutFor(m.partnerValue, m.partnerValue, m.brandValue, half)).toBeCloseTo(m.brandValue - half, 2);
  });
  it('never pays the brand more than its invoice value', () => {
    expect(payoutFor(50000, 1000, 800, 0)).toBe(800);
  });
  it('uses the GRN quantity once recorded', () => {
    const grn = lines.map((l) => ({ ...l, grnQty: 8 }));
    expect(orderMoney(grn, [], []).partnerValue).toBe(10914.8);
  });
});

describe('stages', () => {
  const base = { cancelled: false, priceIssues: 0, brandPoSent: true, confirmed: true, appointments: [], grn: true, outstanding: 0, payouts: [] };
  it('walks the flow', () => {
    expect(stageOf({ ...base, priceIssues: 1 })).toBe('PRICE_HOLD');
    expect(stageOf({ ...base, brandPoSent: false })).toBe('BRAND_PO');
    expect(stageOf({ ...base, confirmed: false })).toBe('BRAND_CONFIRM');
    expect(stageOf({ ...base, grn: false })).toBe('DISPATCH');
    expect(stageOf({ ...base, grn: false, appointments: [{ status: 'DELIVERED' }] })).toBe('GRN');
    expect(stageOf({ ...base, outstanding: 100 })).toBe('PAYMENT');
    expect(stageOf({ ...base, outstanding: 100, payouts: [{ status: 'APPROVED' }] })).toBe('PAYOUT');
    expect(stageOf(base)).toBe('CLOSED');
    expect(stageOf({ ...base, cancelled: true })).toBe('CANCELLED');
  });
  it('adds days across months', () => expect(addDays('2026-12-20', 45)).toBe('2027-02-03'));
});

describe('pasted PO rows', () => {
  it('reads SKUs and ASINs, skips rubbish', () => {
    const { lines, skipped } = parsePasted('SAHYA1LA2GCG\t10\t1,364.35\nB0HVPG1WNL, 5, Rs 714.35\nheader only');
    expect(lines).toEqual([{ sku: 'SAHYA1LA2GCG', qty: 10, price: 1364.35 }, { asin: 'B0HVPG1WNL', qty: 5, price: 714.35 }]);
    expect(skipped).toHaveLength(1);
  });
});

describe('master workbook import', () => {
  const sheets = {
    'Internal Master': [
      ['Internal compiled master'], [],
      ['S.No', 'Brand', 'Category', 'Product name', 'ASIN', 'SKU', 'MRP (Rs)', 'Selling price (Rs)', 'Units', 'GST rate'],
      [1, 'Farmkin', 'Raw Dates', 'Kimia', null, 8919807658579, 449, 336.75, 1, 0.05],
      [2, 'Lil Hug', 'Grocery', null, 'b0g4xgkjwd', 'NUTRI MIX', 349, 349, 1, 0.05],
      [3, 'Lil Hug', 'Grocery', null, null, '', 1, 1, 1, 0.05],
      [null, 'Totals'],
    ],
    'Brand settings': [
      ['Brand-level settings'], [],
      ['Brand', 'Legal entity / name as filed', 'RK World margin (on SP)', 'Backbone commission %', 'Commission base', 'IXD per unit (Rs)', 'Default GST', 'Default units', 'Source file', 'RK World master margin (external file)'],
      ['Farmkin', 'Farmkin', 0.35, 0.05, 'Ex-GST', 5, 0.18, 1, 'x.xlsx', 0.32],
      ['Lil Hug', 'RAFRS LIFESCIENCES Pvt. Ltd', '35%', 12, 'Ex-GST', 5, 0.18, 1, 'y.xlsx', 0.32],
      [], ['Note: internal workings use each brand file'],
    ],
    'Below Rs 200 (excluded)': [['ignored']],
  };
  it('reads brands and products by their headings', () => {
    const r = readWorkbook(sheets);
    expect(r.brands.map((b) => [b.name, b.rkMargin, b.commissionPct, b.commissionBase, b.partnerMasterMargin])).toEqual([['Farmkin', 0.35, 0.05, 'EX', 0.32], ['Lil Hug', 0.35, 0.12, 'EX', 0.32]]);
    expect(r.brands[1].legalName).toBe('RAFRS LIFESCIENCES Pvt. Ltd');
    expect(r.products).toHaveLength(2);
    expect(r.products[0]).toMatchObject({ brand: 'Farmkin', sku: '8919807658579', sellingPrice: 336.75, gstRate: 0.05, asin: null });
    expect(r.products[1].asin).toBe('B0G4XGKJWD');
    expect(r.skipped).toHaveLength(1);
  });
  it('refuses products of a brand with no settings row', () => {
    const bad = { ...sheets, 'Internal Master': [...sheets['Internal Master'].slice(0, 3), [1, 'Ghost', '', '', '', 'X1', 1, 100, 1, 0.05]] };
    expect(() => readWorkbook(bad)).toThrow(/Ghost/);
  });
});

describe('partners', () => {
  const brand = { rkMargin: 0.35, commissionPct: 0.05, commissionBase: 'EX', ixdPerUnit: 5, ixdUpfront: true, defaultGst: 0.18, partnerMargins: { fk: 0.3 } };
  it('has RK World (Amazon) and Flipkart Minutes (Flipkart)', () => {
    expect(DEFAULT_PARTNERS.map((p) => `${p.name}/${p.channel}`)).toEqual(['RK World/Amazon', 'Flipkart Minutes/Flipkart']);
  });
  it('uses the brand margin for a partner unless it has its own', () => {
    expect(marginFor(brand, 'rk')).toBe(0.35);
    expect(marginFor(brand, 'fk')).toBe(0.3);
    expect(marginFor({ rkMargin: 0.35, partnerMargins: null }, 'fk')).toBe(0.35);
    expect(marginFor({ rkMargin: 0.35, partnerMargins: { fk: 'x' } }, 'fk')).toBe(0.35);
  });
  it('checks a Flipkart Minutes PO at its own margin', () => {
    const products: MasterProduct[] = [{ id: 'p', sku: 'A1', asin: null, name: null, sellingPrice: 1000, gstRate: 0.18, active: true }];
    const [ok] = checkLines([{ sku: 'A1', qty: 2, price: 700 }], products, termsFor(brand, 'fk'), false);
    expect(ok.issue).toBeNull();
    const [held] = checkLines([{ sku: 'A1', qty: 2, price: 700 }], products, termsFor(brand, 'rk'), false);
    expect(held.issue).toMatch(/master 650/);
  });
});
