import { describe, expect, it } from 'vitest';
import { addDays, deliveryOf, deliverySummary, dispatchPeriods, dispatchTrend, orderStatuses, productsSold, weekStart, NO_ENTITY } from './dispatchStats';
import type { DailyDispatch } from './pool';
import type { Draft } from './orderSync';

const dd = (id: string, date: string, channel: string, code: string, qty: number, orders: number, entity = '', reversed = false): DailyDispatch =>
  ({ id, date, channel, platform: channel === 'Easy Ship' ? 'Amazon' : 'D2C & CRED', entity, code, name: code === 'A1' ? 'Earbuds' : 'Cable', qty, orders, note: '', by: 'x', reversed });

// Thursday 10 Dec 2026; the week starts Monday 7 Dec
const TODAY = '2026-12-10';
const list: DailyDispatch[] = [
  dd('DD-2612-0009/1', '2026-12-10', 'Website', 'A1', 5, 4, 'Jins'),
  dd('DD-2612-0009/2', '2026-12-10', 'Website', 'B2', 3, 4, 'Jins'), // same entry: its 4 orders count once
  dd('DD-2612-0008/1', '2026-12-10', 'Easy Ship', 'A1', 2, 2, 'Nibit'),
  dd('DD-2612-0007/1', '2026-12-07', 'CRED', 'A1', 1, 1),
  dd('DD-2612-0006/1', '2026-12-06', 'Website', 'B2', 10, 8, 'Jins'),  // last week
  dd('DD-2612-0005/1', '2026-12-08', 'Website', 'A1', 99, 50, 'Jins', true), // taken back: never counts
  dd('DD-2611-0003/1', '2026-11-20', 'Easy Ship', 'A1', 7, 7, 'Nibit'), // last month
];

describe('daily dispatch dashboard', () => {
  it('knows its dates', () => {
    expect(weekStart('2026-12-10')).toBe('2026-12-07');
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('adds up today, this week, the month and to date, orders once per entry, taken-back entries left out', () => {
    const p = Object.fromEntries(dispatchPeriods(list, TODAY).map((x) => [x.key, x]));
    expect(p.today).toMatchObject({ units: 10, orders: 6, from: TODAY });
    expect(p.today.byChannel).toEqual({ Website: { units: 8, orders: 4 }, 'Easy Ship': { units: 2, orders: 2 } });
    expect(p.today.byEntity).toEqual({ Jins: { units: 8, orders: 4 }, Nibit: { units: 2, orders: 2 } });
    expect(p.week).toMatchObject({ units: 11, orders: 7, from: '2026-12-07' });
    expect(p.week.byEntity[NO_ENTITY]).toEqual({ units: 1, orders: 1 });
    expect(p.month).toMatchObject({ units: 21, orders: 15, from: '2026-12-01' });
    expect(p.all).toMatchObject({ units: 28, orders: 22, from: '2026-11-20' });
    expect(dispatchPeriods([], TODAY).map((x) => x.units)).toEqual([0, 0, 0, 0]);
  });
  it('lists products sold, most units first, by channel, with the last day out', () => {
    const all = productsSold(list, 'all', TODAY);
    expect(all.map((x) => [x.code, x.units, x.last])).toEqual([['A1', 15, '2026-12-10'], ['B2', 13, '2026-12-10']]);
    expect(all[0]).toMatchObject({ name: 'Earbuds', byChannel: { Website: 5, 'Easy Ship': 9, CRED: 1 } });
    expect(productsSold(list, 'month', TODAY).map((x) => [x.code, x.units])).toEqual([['B2', 13], ['A1', 8]]);
    expect(productsSold(list, '30d', TODAY).map((x) => [x.code, x.units])).toEqual([['A1', 15], ['B2', 13]]); // 20 Nov is within 30 days
    expect(productsSold(list, '30d', '2026-12-25').find((x) => x.code === 'A1')!.units).toBe(8);
  });
  it('gives every one of the last 30 days, empty days as 0', () => {
    const t = dispatchTrend(list, TODAY);
    expect(t).toHaveLength(30);
    expect(t[0].date).toBe('2026-11-11');
    expect(t[29]).toEqual({ date: TODAY, units: 10, byChannel: { Website: 8, 'Easy Ship': 2 } });
    expect(t.find((x) => x.date === '2026-12-08')!.units).toBe(0); // the taken-back day
    expect(t.reduce((s, x) => s + x.units, 0)).toBe(28);
  });
});

describe('delivery status of pulled orders', () => {
  it('groups Shiprocket statuses', () => {
    expect(['DELIVERED', 'RTO DELIVERED', 'RTO IN TRANSIT', 'UNDELIVERED', 'OUT FOR DELIVERY', 'IN TRANSIT', 'PICKED UP', 'SHIPPED', 'REACHED AT DESTINATION HUB', 'PICKUP SCHEDULED', 'OUT FOR PICKUP', 'CANCELED', 'LOST', '', 'Something new'].map(deliveryOf))
      .toEqual(['DELIVERED', 'RTO', 'RTO', 'EXCEPTION', 'OUT_FOR_DELIVERY', 'IN_TRANSIT', 'IN_TRANSIT', 'IN_TRANSIT', 'IN_TRANSIT', 'PICKUP_PENDING', 'PICKUP_PENDING', 'CANCELLED', 'EXCEPTION', 'UNKNOWN', 'IN_TRANSIT']);
  });
  const draft = (id: string, orderId: string, statusSrc: string, shippedOn: string, sku: string, qty: number, status: Draft['status'] = 'DRAFT'): Draft =>
    ({ id, source: 'SHIPROCKET', channel: 'Website', orderId, orderNo: `WEB-${orderId}`, awb: `AWB${orderId}`, statusSrc, shippedOn, sku, product: sku === 'S1' ? 'Noni 500ml' : 'Soap', qty, status, dispatchNo: status === 'CONFIRMED' ? 'DD-2612-0001' : '' });
  const drafts = [
    draft('D1', '1', 'DELIVERED', '2026-12-01', 'S1', 2, 'CONFIRMED'),
    draft('D2', '1', 'DELIVERED', '2026-12-01', 'S2', 1, 'CONFIRMED'),
    draft('D3', '2', 'IN TRANSIT', '2026-12-02', 'S1', 1, 'CONFIRMED'),
    draft('D4', '3', 'OUT FOR DELIVERY', '2026-12-09', 'S1', 1),
    draft('D5', '4', 'RTO INITIATED', '2026-11-28', 'S2', 1, 'CONFIRMED'),
    draft('D6', '5', 'UNDELIVERED', '2026-12-04', 'S2', 3),
    draft('D7', '6', 'IN TRANSIT', '2026-12-01', 'S1', 1, 'SKIPPED'), // left out by the team: not counted
  ];
  it('makes one row per order, its lines added up, skipped ones left out', () => {
    const o = orderStatuses(drafts);
    expect(o.map((x) => x.orderNo)).toEqual(['WEB-3', 'WEB-5', 'WEB-2', 'WEB-1', 'WEB-4']); // newest first
    expect(o.find((x) => x.orderNo === 'WEB-1')).toMatchObject({ units: 3, products: 'Noni 500ml · Soap', delivery: 'DELIVERED', confirmed: true, awb: 'AWB1' });
    expect(o.find((x) => x.orderNo === 'WEB-3')!.confirmed).toBe(false);
  });
  it('counts each group and lists orders still open after N days, oldest first', () => {
    const s = deliverySummary(orderStatuses(drafts), TODAY, 5);
    expect(s.total).toBe(5);
    expect(s.counts).toMatchObject({ DELIVERED: 1, IN_TRANSIT: 1, OUT_FOR_DELIVERY: 1, RTO: 1, EXCEPTION: 1, CANCELLED: 0, PICKUP_PENDING: 0 });
    expect(s.late.map((x) => [x.orderNo, x.age])).toEqual([['WEB-2', 8], ['WEB-5', 6]]); // delivered and RTO are not chased here; WEB-3 is only 1 day old
    expect(deliverySummary(orderStatuses(drafts), TODAY, 1).late.map((x) => x.orderNo)).toEqual(['WEB-2', 'WEB-5', 'WEB-3']);
  });
});
