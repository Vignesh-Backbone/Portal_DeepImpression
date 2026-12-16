import { describe, expect, it } from 'vitest';
import { productLines, readStockFile, shortName, soldPerDay, taskItems, taskStep, type ProductState } from '@/lib/productActions';

const H = ['sku', 'asin', 'product_name', 'status', 'fulfillment', 'price', 'available', 'fc_transfer', 'reserved', 'inbound_working', 'inbound_shipped', 'inbound_receiving', 'researching', 'merchant_available', 'units_30', 'units_60', 'units_90', 'units_180', 'days_30', 'days_60', 'days_90', 'days_180'];
interface R { sku?: string; asin?: string; status?: string; f?: string; av?: number; res?: number; ship?: number; fbm?: number; u?: number; d?: number }
const row = (r: R) => [r.sku ?? 'S1', r.asin ?? 'A1', 'Shampoo', r.status ?? 'Active', r.f ?? 'FBA', 100, r.av ?? 0, 0, r.res ?? 0, 0, r.ship ?? 0, 0, 0, r.fbm ?? 0, ...[1, 2, 3, 6].map((k) => (r.u ?? 300) * k), ...[1, 2, 3, 6].map((k) => (r.d ?? 30) * k)];
const file = (rows: R[], ads: (string | number)[][] | null = [], runDate = '2026-12-16') => readStockFile('x', runDate, { ads_connected: ads !== null, tabs: { Stock_Now: [H, ...rows.map(row)], Ads_Products: [['sku', 'spend_7', 'sales_7', 'spend_30', 'sales_30'], ...(ads ?? [])] } });
const types = (f: ReturnType<typeof file>, st?: ProductState, earlier?: ReturnType<typeof file>) => productLines(f, new Map(st ? [['A1', st]] : []), earlier ?? null)[0]?.actions.map((a) => a.type) ?? [];

describe('product actions', () => {
  it('adds FBA and warehouse units of a product before working out what it sells a day', () => {
    expect(soldPerDay([{ units: [408, 553, 713, 1456], inStock: [28, 58, 88, 166] }, { units: [236, 240, 252, 517], inStock: [10, 20, 22, 76] }])).toBeCloseTo((644 / 28 + 793 / 58) / 2);
    expect(soldPerDay([{ units: [9, 9, 9, 16], inStock: [2, 2, 2, 9] }])).toBeCloseTo(16 / 9);   // windows under a week in stock do not count
    expect(soldPerDay([{ units: [9, 9, 9, 9], inStock: [2, 2, 2, 2] }])).toBeCloseTo(0.3);
  });
  it('sends what is missing for 20 days, counting what is on the way, and not for a product being sold out', () => {
    const f = file([{ av: 50, ship: 100 }, { sku: 'S2', f: 'FBM', fbm: 30, u: 0 }], null), l = productLines(f)[0];
    expect(l.perDay).toBe(10); expect(l.actions[0]).toMatchObject({ type: 'send_fba', units: 50 }); expect(l.actions[0].text).toContain('30 can come from our own warehouse');
    expect(types(f, 'SELLOUT')).not.toContain('send_fba');
    expect(types(file([{ av: 50, ship: 200 }], null))).toEqual([]);
  });
  it('judges an ad by the stock of the SKU it advertises, and never says stop and scale together', () => {
    const two = [{ av: 0, ship: 400 }, { sku: 'S2', f: 'FBM', fbm: 200, u: 0 }];
    expect(types(file(two, [['S1', 100, 1000, 400, 4000]]))).toEqual(['move_ads']);
    expect(types(file([{ av: 20, ship: 400 }], [['S1', 100, 1000, 400, 4000]]))).toEqual(['stop_ads']);   // 2 days left
    expect(types(file([{ av: 300 }], [['S1', 500, 1000, 900, 4000]]))).toEqual(['lower_bids']);
    expect(types(file([{ av: 300 }], [['S1', 250, 1000, 900, 4000]]))).toEqual([]);
    expect(types(file([{ av: 300 }], [['S1', 20, 0, 900, 4000]]))).toEqual([]);   // too little spent to say anything
    expect(types(file([{ av: 400 }]))).toEqual(['start_ads']);
    expect(types(file([{ av: 400 }]), 'SELLOUT')).toEqual([]);
    expect(types(file([{ av: 400 }], null))).toEqual([]);   // ads not connected: nothing said about ads
  });
  it('calls units stuck only when they were held a week before too', () => {
    const now = file([{ av: 300, res: 60 }], null);
    expect(types(now)).toEqual([]);
    expect(types(now, undefined, file([{ av: 300, res: 10 }], null, '2026-12-09'))).toEqual([]);
    expect(productLines(now, new Map(), file([{ av: 300, res: 45 }], null, '2026-12-09'))[0].actions).toMatchObject([{ type: 'fc_stuck', units: 25 }]);
  });
  it('finds slow stock and listings to fix, and leaves dead listings out', () => {
    expect(productLines(file([{ av: 1500 }], null))[0].actions).toMatchObject([{ type: 'slow_stock', units: 300, value: 30000 }]);
    expect(types(file([{ status: 'Inactive', av: 300 }], null))).toEqual(['listing']);
    const dead = file([{ status: 'Inactive', u: 0, d: 0 }], null);
    expect(productLines(dead)).toEqual([]); expect(types(dead, 'KEEP')).toEqual(['listing']);
  });
  it('lists the items of a kind of work and keeps the pack size of a long name', () => {
    const l = productLines(file([{ av: 50 }], null));
    expect(taskItems(l, 'stock')).toHaveLength(1); expect(taskItems(l, 'ads')).toEqual([]);
    expect(shortName(`${'Long name '.repeat(12)}20ml x 12 Sachet`)).toMatch(/….*20ml x 12 Sachet$/);
  });
  it('makes, updates and finishes a task, and waits 3 days after a person finished it', () => {
    const now = new Date('2026-12-16T05:00:00Z'), ago = (d: number) => new Date(+now - d * 864e5);
    expect(taskStep(3, null, now)).toBe('create'); expect(taskStep(0, null, now)).toBe('none');
    expect(taskStep(3, { open: true, finishedAt: null, byDesk: false }, now)).toBe('update'); expect(taskStep(0, { open: true, finishedAt: null, byDesk: false }, now)).toBe('finish');
    expect(taskStep(3, { open: false, finishedAt: ago(1), byDesk: false }, now)).toBe('none'); expect(taskStep(3, { open: false, finishedAt: ago(4), byDesk: false }, now)).toBe('create');
    expect(taskStep(3, { open: false, finishedAt: ago(1), byDesk: true }, now)).toBe('create');
  });
});
