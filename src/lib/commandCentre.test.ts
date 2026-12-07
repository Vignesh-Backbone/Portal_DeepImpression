import { describe, expect, it } from 'vitest';
import { buildAll } from '@/lib/commandCentre';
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
    expect(amz.last7.units).toBe(35); expect(amz.prev7.units).toBe(70); expect(amz.unitsChange).toBeCloseTo(-0.5);
    expect(amz.acos).toBeCloseTo(0.5);
    expect(b.last7.revenue).toBe(3500 + 300);
    expect(b.skus.find((s) => s.platform === 'Flipkart')!.sku).toBe('X1');
    expect(d.alerts.map((a) => a.kind).sort()).toEqual(['acos', 'sales']);
    expect(d.alerts[0].level).toBe('critical');
  });
  it('picks one file a week', () => {
    const f = ['2026-12-07','2026-12-05','2026-12-04','2026-11-30','2026-11-29','2026-11-22','2026-11-10'].map((runDate) => ({ runDate }));
    expect(pickWeekly(f).map((x) => x.runDate)).toEqual(['2026-12-07', '2026-11-30', '2026-11-22']);
  });
});
