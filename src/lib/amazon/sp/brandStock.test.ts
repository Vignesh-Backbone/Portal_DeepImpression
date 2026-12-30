import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { stockRows } from './brandStock';
import { productLines, soldPerDay } from '@/lib/productActions';

const listing = (sku: string, asin: string, channel: string, over: Record<string, unknown> = {}) => ({ sku, asin, name: `Product ${asin}`, price: 199, mfnQty: null, status: 'Active', channel, ...over });

describe('the stock file made from Desk\'s own Amazon data', () => {
  const today = '2026-12-30';
  const rows = stockRows(
    [listing('FBA-1', 'B01', 'AMAZON_IN'), listing('FBM-1', 'B01', 'DEFAULT', { mfnQty: 40 }), listing('OLD', 'B02', 'AMAZON_IN', { status: 'Inactive' })],
    [{ sku: 'FBA-1', asin: 'B01', fulfillable: 12, reserved: 3, inbound: 20 }, { sku: 'LOOSE', asin: 'B03', fulfillable: 5, reserved: 0, inbound: 0 }],
    [{ date: '2026-12-29', sku: 'FBA-1', qty: 2 }, { date: '2026-12-01', sku: 'FBA-1', qty: 4 }, { date: '2026-11-15', sku: 'FBA-1', qty: 6 }, { date: '2026-12-30', sku: 'FBA-1', qty: 9 }, { date: '2026-12-20', sku: 'FBM-1', qty: 1 }],
    today, '2026-11-10', new Map([['FBA-1', new Set(['2026-12-27', '2026-12-28'])]]),
  );
  const row = (sku: string) => rows.find((r) => r.sku === sku)!;

  it('has a row per listing, and one for stock Amazon counts under a SKU with no listing', () => {
    expect(rows.map((r) => r.sku).sort()).toEqual(['FBA-1', 'FBM-1', 'LOOSE', 'OLD']);
    expect(row('LOOSE')).toMatchObject({ asin: 'B03', fba: true, available: 5, active: false });
  });

  it('reads Amazon\'s count for an FBA SKU and the listed quantity for one we ship ourselves', () => {
    expect(row('FBA-1')).toMatchObject({ fba: true, active: true, price: 199, available: 12, reserved: 3, inbound: 20, fbm: 0 });
    expect(row('FBM-1')).toMatchObject({ fba: false, available: 0, fbm: 40 });
    expect(row('OLD').active).toBe(false);
  });

  it('adds up units sold over 30, 60, 90 and 180 days ending yesterday', () => {
    expect(row('FBA-1').units).toEqual([6, 12, 12, 12]);   // today's 9 are not in yet
  });

  it('counts days in stock only as far back as Desk holds orders, less the days counted at zero', () => {
    expect(row('FBA-1').inStock).toEqual([28, 48, 48, 48]);   // 50 days of orders, 2 days empty
    expect(row('FBM-1').inStock).toEqual([30, 50, 50, 50]);
    expect(soldPerDay([row('FBA-1'), row('FBM-1')])).toBeCloseTo((13 / 50 + 13 / 50) / 2);
  });

  it('is what product actions need: one line per product, with cover from both SKUs', () => {
    const [line] = productLines({ brand: 'x', runDate: today, marketplace: 'amazon.in', rows, ads: null });
    expect(line).toMatchObject({ asin: 'B01', fba: 12, fbm: 40, onTheWay: 23, units30: 7 });
  });
});
