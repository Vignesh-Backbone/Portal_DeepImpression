import { describe, expect, it } from 'vitest';
import { daysIn, forecastMonth, nextMonth, runRate, skuNeeds } from './forecast';

describe('forecast', () => {
  it('knows the next month and its days', () => {
    expect(nextMonth('2026-12-10')).toBe('2027-01'); expect(daysIn('2027-02')).toBe(28); expect(daysIn('2026-12')).toBe(31);
  });
  it('averages the last days, zero days included', () => {
    expect(runRate([{ date: '2026-12-01', units: 10, revenue: 1000 }, { date: '2026-12-02', units: 0, revenue: 0 }])).toEqual({ units: 5, revenue: 500, days: 2 });
  });
  it('adds growth and an event spike for its days only', () => {
    const f = forecastMonth({ units: 10, revenue: 1000 }, '2027-01', { growthPct: 10, events: [{ name: 'Republic Day sale', from: '2027-01-20', days: 3, spikePct: 200 }] });
    expect(f.baseUnits).toBeCloseTo(11 * 31);
    expect(f.eventUnits).toBeCloseTo(11 * 2 * 3);
    expect(f.units).toBeCloseTo(11 * 31 + 66);
    expect(f.byDay.find((d) => d.date === '2027-01-21')?.event).toBe('Republic Day sale');
    expect(f.byDay.find((d) => d.date === '2027-01-23')?.event).toBeNull();
    expect(f.asp).toBe(100);
  });
  it('lets an event that starts last month run into this one', () => {
    const f = forecastMonth({ units: 10, revenue: 0 }, '2027-01', { growthPct: 0, events: [{ name: 'Year end', from: '2026-12-30', days: 4, spikePct: 100 }] });
    expect(f.eventUnits).toBeCloseTo(20);
  });
  it('splits the forecast over products and shows the shortfall', () => {
    const f = forecastMonth({ units: 10, revenue: 0 }, '2027-02', { growthPct: 0, events: [] });   // 280 units
    const n = skuNeeds([{ sku: 'A', platform: 'Amazon', product: 'A', units: 30, stock: 50, inbound: 20 }, { sku: 'B', platform: 'Amazon', product: 'B', units: 10, stock: 100 }], f);
    expect(n[0]).toMatchObject({ sku: 'A', need: 210, have: 70, short: 140 });
    expect(n[1]).toMatchObject({ sku: 'B', need: 70, short: 0 });
  });
});
