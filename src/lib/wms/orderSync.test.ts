import { describe, expect, it } from 'vitest';
import { dayOf, itemsFor, newLines, parseShiprocketOrders, parseShiprocketStatuses, planDay, readDrafts, readSkuMap, statusChanges } from './orderSync';

const sample = { data: [
  { id: 101, channel_order_id: 'WEB-1', status: 'DELIVERED', customer_name: 'kept out', products: [{ name: 'Noni 500ml', channel_sku: 'NONI500', quantity: 2 }], shipments: [{ awb: 'AWB1', pickedup_timestamp: '2026-12-09 15:20:00' }] },
  { id: 102, channel_order_id: 'WEB-2', status: 'IN TRANSIT', products: [{ name: 'Combo', channel_sku: 'COMBO-2', quantity: 1 }], shipments: [{ awb: 'AWB2', pickedup_timestamp: '2026-12-09 16:00:00' }] },
  { id: 103, channel_order_id: 'WEB-3', status: 'READY TO SHIP', products: [{ channel_sku: 'NONI500', quantity: 5 }], shipments: [{}] },
  { id: 104, channel_order_id: 'WEB-4', status: 'CANCELED', products: [{ channel_sku: 'NONI500', quantity: 1 }], shipments: [] },
  { id: 105, channel_order_id: 'WEB-5', status: 'PICKED UP', products: [{ channel_sku: 'MYSTERY', quantity: 1 }], shipments: [{ awb: 'AWB5', pickedup_timestamp: '2026-12-10 10:00:00' }] },
] };

describe('Shiprocket orders into warehouse drafts', () => {
  const lines = parseShiprocketOrders(sample);
  it('keeps only parcels that left, dated by pickup, with no customer details', () => {
    expect(lines.map((l) => [l.orderNo, l.sku, l.qty, l.shippedOn, l.awb])).toEqual([['WEB-1', 'NONI500', 2, '2026-12-09', 'AWB1'], ['WEB-2', 'COMBO-2', 1, '2026-12-09', 'AWB2'], ['WEB-5', 'MYSTERY', 1, '2026-12-10', 'AWB5']]);
    expect(JSON.stringify(lines)).not.toContain('kept out');
  });
  it('reads the list under data.data too', () => expect(parseShiprocketOrders({ data: { data: sample.data } })).toHaveLength(3));
  it('never adds an order twice', () => {
    expect(newLines(lines.slice(0, 1), lines).map((l) => l.orderNo)).toEqual(['WEB-2', 'WEB-5']);
    expect(newLines([], [...lines, lines[0]]).find((l) => l.orderNo === 'WEB-1')!.qty).toBe(4);
  });
  it('turns a day into one dispatch: combos expand, orders counted once, unknown SKUs listed', () => {
    const drafts = readDrafts(lines.map((l, i) => ({ draft_id: `D${i}`, source: l.source, channel: l.channel, order_id: l.orderId, order_no: l.orderNo, awb: l.awb, status_src: l.statusSrc, shipped_on: l.shippedOn, sku: l.sku, product: l.product, qty: l.qty, status: 'DRAFT', dispatch_no: '' })));
    const map = readSkuMap([{ sku: 'combo-2', item_code: 'B0NONI', qty_per: 2 }, { sku: 'COMBO-2', item_code: 'B0SOAP', qty_per: 1 }, { sku: 'NONI500', item_code: 'B0NONI', qty_per: 1 }]);
    const p = planDay(drafts, '2026-12-09', 'Website', map, new Set(['B0NONI', 'B0SOAP']));
    expect(p.orders).toBe(2);
    expect(p.lines).toEqual([{ code: 'B0NONI', qty: 4 }, { code: 'B0SOAP', qty: 1 }]);
    expect(p.unmatched).toEqual([]);
    expect(planDay(drafts, '2026-12-10', 'Website', map, new Set(['B0NONI'])).unmatched).toEqual(['MYSTERY']);
  });
  it('an SKU that is already a warehouse code needs no match', () => expect(itemsFor('b0noni', new Map(), new Set(['B0NONI']))).toEqual([{ code: 'B0NONI', per: 1 }]));
  it('reads dates', () => { expect(dayOf('2026-12-09 23:10:00')).toBe('2026-12-09'); expect(dayOf('')).toBe(''); });
  it('reads every order\'s current status, without customer details, and finds the drafts to refresh', () => {
    const states = parseShiprocketStatuses(sample);
    expect(states.map((x) => [x.orderId, x.statusSrc, x.awb])).toEqual([['101', 'DELIVERED', 'AWB1'], ['102', 'IN TRANSIT', 'AWB2'], ['103', 'READY TO SHIP', ''], ['104', 'CANCELED', ''], ['105', 'PICKED UP', 'AWB5']]);
    expect(JSON.stringify(states)).not.toContain('kept out');
    const drafts = [
      { id: 'D1', source: 'SHIPROCKET' as const, orderId: '101', statusSrc: 'IN TRANSIT', awb: 'AWB1' }, // now delivered
      { id: 'D2', source: 'SHIPROCKET' as const, orderId: '102', statusSrc: 'IN TRANSIT', awb: '' },     // same status, AWB now known
      { id: 'D3', source: 'SHIPROCKET' as const, orderId: '105', statusSrc: 'PICKED UP', awb: 'AWB5' },  // unchanged
      { id: 'D4', source: 'SHIPROCKET' as const, orderId: '999', statusSrc: 'IN TRANSIT', awb: '' },     // older than the pull window: left as it is
      { id: 'D5', source: 'EASYECOM' as const, orderId: '101', statusSrc: 'SHIPPED', awb: '' },          // another source with the same id
    ];
    expect([...statusChanges(drafts, states)]).toEqual([['D1', { statusSrc: 'DELIVERED', awb: 'AWB1' }], ['D2', { statusSrc: 'IN TRANSIT', awb: 'AWB2' }]]);
  });
});

import { isOurPickup, otherPickupDrafts, parseShiprocketOrders as parsePick } from './orderSync';
describe('pickup locations', () => {
  it('reads the pickup location of each order line', () => {
    const json = { data: [{ id: 1, status: 'DELIVERED', pickup_location: 'Backbone WH', shipments: [{ pickedup_timestamp: '2026-12-10 10:00:00' }], products: [{ channel_sku: 'A', quantity: 1 }] }] };
    expect(parsePick(json)[0].pickup).toBe('Backbone WH');
  });
  it('counts every location until one is chosen, then only ours', () => {
    expect(isOurPickup('Brand Office', [])).toBe(true);
    expect(isOurPickup('backbone wh', ['Backbone WH'])).toBe(true);
    expect(isOurPickup('Brand Office', ['Backbone WH'])).toBe(false);
  });
  it('leaves out waiting drafts from another location, found from the draft or the latest status', () => {
    const drafts = [
      { id: 'D1', source: 'SHIPROCKET' as const, orderId: '1', status: 'DRAFT' as const, pickup: 'Brand Office' },
      { id: 'D2', source: 'SHIPROCKET' as const, orderId: '2', status: 'DRAFT' as const, pickup: '' },
      { id: 'D3', source: 'SHIPROCKET' as const, orderId: '3', status: 'DRAFT' as const, pickup: 'Backbone WH' },
      { id: 'D4', source: 'SHIPROCKET' as const, orderId: '4', status: 'CONFIRMED' as const, pickup: 'Brand Office' },
    ];
    const states = [{ source: 'SHIPROCKET' as const, orderId: '2', statusSrc: 'SHIPPED', awb: '', pickup: 'Brand Office' }];
    expect([...otherPickupDrafts(drafts, states, ['Backbone WH']).keys()]).toEqual(['D1', 'D2']);
    expect(otherPickupDrafts(drafts, states, []).size).toBe(0);
  });
});

import { afterOpening } from './orderSync';
describe('opening stock cut-off', () => {
  it('pulls nothing shipped before 10 Dec 2026 (already in the opening stock)', () => {
    expect(afterOpening({ shippedOn: '2026-12-09' })).toBe(false);
    expect(afterOpening({ shippedOn: '2026-12-10' })).toBe(true);
  });
});
