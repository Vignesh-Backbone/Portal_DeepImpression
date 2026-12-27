import { describe, expect, it } from 'vitest';
import { orderSpotlight, type SpotItem } from '@/lib/spotlight';
import {
  buildSale, clientSaleNote, dueLabel, onPlatform, openSales, packMark, packSale, platformNames, saleCounts, saleNote, salePhase, saleSpotItem,
  unpackMark, unpackSale, type SaleEvent,
} from '@/lib/saleEvents';

const at = (day: string, time = '10:00') => new Date(`${day}T${time}:00+05:30`);
const sale = (over: Partial<SaleEvent> = {}): SaleEvent => ({ id: 'e1', title: 'Great Republic Day Sale', platform: 'Amazon', start: '2027-01-20', end: '2027-01-24', planDue: '2027-01-10', dealsDue: '2027-01-12', clients: true, ...over });

describe('a sale event as typed', () => {
  it('fills the blanks: one day long, plans due on the first day, deals due with the plans', () => {
    expect(buildSale({ title: '  Big   Billion Days ', start: '2027-10-01' })).toEqual({ title: 'Big Billion Days', platform: 'All platforms', start: '2027-10-01', end: '2027-10-01', planDue: '2027-10-01', dealsDue: '2027-10-01', clients: false });
    expect(buildSale({ title: 'X sale', start: '2027-10-05', end: '2027-10-09', planDue: '2027-09-25' })?.dealsDue).toBe('2027-09-25');
  });
  it('refuses no name, no first day, an end before the start, or a due day after the sale', () => {
    expect(buildSale({ title: ' ', start: '2027-10-01' })).toBeNull();
    expect(buildSale({ title: 'Sale', start: 'soon' })).toBeNull();
    expect(buildSale({ title: 'Sale', start: '2027-10-05', end: '2027-10-01' })).toBeNull();
    expect(buildSale({ title: 'Sale', start: '2027-10-05', end: '2027-10-06', planDue: '2027-10-09' })).toBeNull();
  });
  it('survives being stored, and skips what it cannot read', () => {
    const e = sale();
    const { id: _id, ...rest } = e;
    expect(unpackSale('e1', packSale(rest))).toEqual(e);
    expect(unpackSale('x', 'not json')).toBeNull();
    expect(unpackSale('x', '{"t":"No date"}')).toBeNull();
  });
});

describe('when a sale shows', () => {
  it('is upcoming, live through its last day in India, then over', () => {
    expect(salePhase(sale(), at('2027-01-19', '23:59'))).toBe('upcoming');
    expect(salePhase(sale(), at('2027-01-20', '00:01'))).toBe('live');
    expect(salePhase(sale(), at('2027-01-24', '23:59'))).toBe('live');
    expect(salePhase(sale(), at('2027-01-25', '00:01'))).toBe('over');
  });
  it('lists open sales nearest first', () => {
    const list = openSales([sale({ id: 'late', start: '2027-03-01', end: '2027-03-02' }), sale({ id: 'gone', start: '2026-12-01', end: '2026-12-02' }), sale()], at('2027-01-05'));
    expect(list.map((e) => e.id)).toEqual(['e1', 'late']);
  });
  it('counts down to the first day, then to the last, and leads the slot', () => {
    expect(saleSpotItem(sale(), at('2027-01-05'), 'n', '/sale-events')).toMatchObject({ id: 'sale:e1', kind: 'sale', title: 'Great Republic Day Sale', at: at('2027-01-20', '00:00').toISOString(), link: '/sale-events' });
    expect(saleSpotItem(sale(), at('2027-01-21'), 'n')).toMatchObject({ title: 'Great Republic Day Sale is live', at: at('2027-01-24', '00:00').toISOString() });
    const sooner: SpotItem = { id: 'h', kind: 'holiday', title: 'Pongal', at: at('2027-01-14', '00:00').toISOString(), allDay: true };
    expect(orderSpotlight([sooner, saleSpotItem(sale(), at('2027-01-05'), 'n')], at('2027-01-05')).map((i) => i.kind)).toEqual(['sale', 'holiday']);
  });
});

describe('which brands a sale covers', () => {
  it('reads the platform names off a brand\'s accounts', () => {
    expect(platformNames([{ platforms: [{ name: 'Amazon' }, { name: 'Flipkart' }] }, { platforms: [{ name: 'Noon' }] }, { legalName: 'x' }])).toEqual(['Amazon', 'Flipkart', 'Noon']);
    expect(platformNames(null)).toEqual([]);
  });
  it('matches on the platform, keeps a brand with nothing listed, and takes every brand for an all-platform sale', () => {
    expect(onPlatform('Amazon', ['Amazon India', 'Flipkart'])).toBe(true);
    expect(onPlatform('Amazon', ['amazon.ae'])).toBe(true);
    expect(onPlatform('Flipkart', ['Amazon', 'Noon'])).toBe(false);
    expect(onPlatform('Swiggy Instamart', ['Swiggy'])).toBe(true);
    expect(onPlatform('Flipkart', [])).toBe(true);
    expect(onPlatform('All platforms', ['Noon'])).toBe(true);
  });
});

describe('a brand\'s marks', () => {
  it('survive being stored; a plan link must be safe', () => {
    expect(unpackMark(packMark('c1', 'plan', 'https://docs.google.com/x'))).toEqual({ clientId: 'c1', kind: 'plan', link: 'https://docs.google.com/x' });
    expect(unpackMark(packMark('c1', 'plan', 'javascript:alert(1)'))).toEqual({ clientId: 'c1', kind: 'plan' });
    expect(unpackMark('{"c":"c1","k":"other"}')).toBeNull();
  });
  it('are counted over the brands taking part', () => {
    const m = { at: '', by: '' };
    expect(saleCounts([{ plan: m, deals: m, skip: null }, { plan: m, deals: null, skip: null }, { plan: null, deals: null, skip: null }, { plan: null, deals: null, skip: m }]))
      .toEqual({ total: 3, plan: 2, deals: 1, skip: 1, planOpen: 1, dealsOpen: 2 });
  });
});

describe('the words', () => {
  const now = at('2027-01-08');
  it('say how far a due day is', () => {
    expect(dueLabel('2027-01-10', now)).toBe('due in 2 days');
    expect(dueLabel('2027-01-09', now)).toBe('due tomorrow');
    expect(dueLabel('2027-01-08', now)).toBe('due today');
    expect(dueLabel('2027-01-05', now)).toBe('3 days late');
  });
  it('tell a KAM what is still open, and a lead the team\'s progress', () => {
    const c = { total: 5, plan: 3, deals: 4, skip: 0, planOpen: 2, dealsOpen: 1 };
    expect(saleNote(sale(), c, true, now)).toBe('2 of your 5 brands still need an event plan (due in 2 days); deals and deal prices to close for 1 (due in 4 days).');
    expect(saleNote(sale(), c, false, now)).toBe('3 of 5 event plans submitted (due in 2 days); deals closed for 4 of 5 (due in 4 days).');
    expect(saleNote(sale(), { total: 2, plan: 2, deals: 2, skip: 0, planOpen: 0, dealsOpen: 0 }, true, now)).toBe('All your event plans are submitted and deals closed.');
    expect(saleNote(sale({ note: 'Prime early access' }), { total: 0, plan: 0, deals: 0, skip: 0, planOpen: 0, dealsOpen: 0 }, true, now)).toBe('Prime early access');
  });
  it('ask a brand to close its deals, with no counts or other brands', () => {
    expect(clientSaleNote(sale(), now)).toBe('Please close your deals and deal prices with your Backbone manager by 12 Jan. The sale runs 20 Jan to 24 Jan.');
    expect(clientSaleNote(sale(), at('2027-01-21'))).toBe('The Amazon sale runs until 24 Jan. Talk to your Backbone manager about any deal changes.');
  });
});
