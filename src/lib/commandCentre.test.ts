import { describe, expect, it } from 'vitest';
import { buildAll, parsePeriod, spanOf } from '@/lib/commandCentre';
import { canSee, clientNames, slugMatches } from '@/lib/commandCentreScope';
import { pickWeekly } from '@/lib/commandCentreDrive';
const H = ['date','portal','sku','revenue','units','orders','ad_spend','ad_sales','net_profit'];
const wk = (start: number, units: number) => Array.from({ length: 7 }, (_, i) => [`2026-12-${String(start + i).padStart(2, '0')}`, 'Amazon.in', 'A1', units * 100, units, units, 50, 100, 10]);
describe('command centre', () => {
  it('compares the last 7 days with the 7 before and flags a drop and high ACoS', () => {
    const d = buildAll([
      { brand: 'fulva', kind: 'sales', runDate: '2026-12-08', tabs: { DB_SkuDaily: [H, ...wk(1, 10)] } },
      { brand: 'fulva', kind: 'sales', runDate: '2026-12-15', tabs: { DB_SkuDaily: [H, ...wk(8, 5)] } },
      { brand: 'fulva', kind: 'kam', runDate: '2026-12-15', tabs: { KAM_Upload: [['date','portal','sku','product','units','revenue','orders','ad_spend','ad_sales','stock_units'], ['2026-12-14','Flipkart','"""SKU:X1"""','"""SKU:X1"""',2,300,2,0,0,null]] } },
    ], '2026-12-15');
    const b = d.brands[0];
    expect(b.name).toBe('Fulva');
    const amz = b.platforms.find((p) => p.platform === 'Amazon.in')!;
    expect(amz.cur.units).toBe(35); expect(amz.prev.units).toBe(70); expect(amz.unitsChange).toBeCloseTo(-0.5);
    expect(amz.acos).toBeCloseTo(0.5);
    expect(b.cur.revenue).toBe(3500 + 300);
    expect(b.skus.find((s) => s.platform === 'Flipkart')!.sku).toBe('X1');
    expect(d.alerts.map((a) => a.kind).sort()).toEqual(['acos', 'sales']);
    expect(d.alerts[0].level).toBe('critical');
  });
  it('works out the dates of each period', () => {
    expect(parsePeriod('30d')).toEqual({ kind: 'last', days: 30 });
    expect(parsePeriod('nonsense')).toEqual({ kind: 'last', days: 7 });
    expect(parsePeriod('custom', '2026-12-05', '2026-12-01')).toEqual({ kind: 'last', days: 7 });   // start after end
    expect(parsePeriod('custom', '2026-01-01', '2026-12-01')).toEqual({ kind: 'last', days: 7 });   // too long
    expect(spanOf({ kind: 'last', days: 30 }, '2026-12-06', '2026-12-08')).toEqual({ from: '2026-11-07', to: '2026-12-06', prevFrom: '2026-10-08', prevTo: '2026-11-06', days: 30 });
    expect(spanOf({ kind: 'mtd' }, '2026-12-06', '2026-12-08')).toEqual({ from: '2026-12-01', to: '2026-12-06', prevFrom: '2026-11-01', prevTo: '2026-11-06', days: 6 });
    expect(spanOf({ kind: 'mtd' }, '2026-03-31', '2026-03-31').prevTo).toBe('2026-02-28');          // never runs into this month
    expect(spanOf({ kind: 'mtd' }, '2026-11-28', '2026-12-02').days).toBe(0);                        // nothing yet this month
    expect(spanOf({ kind: 'range', from: '2026-11-10', to: '2026-11-19' }, '2026-12-06', '2026-12-08')).toEqual({ from: '2026-11-10', to: '2026-11-19', prevFrom: '2026-10-31', prevTo: '2026-11-09', days: 10 });
  });
  it('adds up a picked period and hides a change it cannot back up', () => {
    const rows = [{ brand: 'fulva', kind: 'sales', runDate: '2026-12-08', tabs: { DB_SkuDaily: [H, ...wk(1, 10)] } }, { brand: 'fulva', kind: 'sales', runDate: '2026-12-15', tabs: { DB_SkuDaily: [H, ...wk(8, 5)] } }];
    const mtd = buildAll(rows, '2026-12-15', { kind: 'mtd' }).brands[0];
    expect(mtd.cur.units).toBe(105); expect(mtd.revenueChange).toBeNull(); expect(mtd.days.length).toBe(14);
    const picked = buildAll(rows, '2026-12-15', { kind: 'range', from: '2026-12-06', to: '2026-12-09' }).brands[0];
    expect(picked.cur.units).toBe(30); expect(picked.prev.units).toBe(40); expect(picked.unitsChange).toBeCloseTo(-0.25);
    expect(picked.alerts.map((a) => a.kind).sort()).toEqual(['acos', 'sales']);   // alerts stay on the latest 7 days
  });
  it('shows a KAM only their own brands', () => {
    const names = [...clientNames({ name: 'BSY & Malano', brands: [{ name: 'BSY' }, { name: 'Malano' }] }), ...clientNames({ name: 'Boat' }), ...clientNames({ name: "Megha's" }), ...clientNames({ name: 'Double Horse' })];
    for (const s of ['bsy-noni', 'boat-uae', 'boat-ksa', 'meghas', 'double-horse']) expect(slugMatches(s, names)).toBe(true);
    for (const s of ['fulva', 'tpv-philips', 'salpido-uae', 'nibit-distribution-uae', 'arabgraph']) expect(slugMatches(s, names)).toBe(false);
    expect(slugMatches('tpv-philips', clientNames({ name: 'PHILIPS' }))).toBe(true);
    expect(slugMatches('arabgraph', clientNames({ name: 'Arab Graph' }))).toBe(true);
    expect(clientNames({ name: 'A & B' })).toEqual([]);                            // too short to match anything safely
    expect(canSee({ all: false, names: [] }, 'fulva')).toBe(false);
    expect(canSee({ all: true }, 'fulva')).toBe(true);
  });
  it('picks one file a week', () => {
    const f = ['2026-12-07','2026-12-05','2026-12-04','2026-11-30','2026-11-29','2026-11-22','2026-11-10'].map((runDate) => ({ runDate }));
    expect(pickWeekly(f).map((x) => x.runDate)).toEqual(['2026-12-07', '2026-11-30', '2026-11-22']);
  });
});

describe('groupAlerts', () => {
  it('puts everything flagged for one brand and platform on one card', async () => {
    const { groupAlerts } = await import('./commandCentre');
    const a = (brand: string, platform: string, kind: 'sales' | 'acos' | 'stale', level: 'critical' | 'watch') => ({ level, kind, brand, brandName: brand, platform, title: kind, detail: '' });
    const g = groupAlerts([a('fulva', 'Amazon.in', 'sales', 'watch'), a('meghas', 'Amazon.in', 'sales', 'watch'), a('fulva', 'Amazon.in', 'acos', 'critical'), a('fulva', 'Flipkart', 'acos', 'watch')]);
    expect(g.map((x) => [x.brand, x.platform, x.level, x.items.length])).toEqual([['fulva', 'Amazon.in', 'critical', 2], ['meghas', 'Amazon.in', 'watch', 1], ['fulva', 'Flipkart', 'watch', 1]]);
  });
});
