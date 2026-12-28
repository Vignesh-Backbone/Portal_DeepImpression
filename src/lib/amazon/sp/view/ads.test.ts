import { describe, it, expect } from 'vitest';
import type { StoredRow } from '@/lib/amazon/aggregate';
import { adsSummary, doneLines, feedOf, plainChange } from './ads';

const row = (o: Partial<StoredRow>): StoredRow => ({ date: '2026-12-01', period: 'D', adType: 'SP', level: 'CAMPAIGN', campaignId: 'c1', campaignName: 'Chips | Exact', adGroupId: null, adGroupName: null, targetId: null, keywordText: null, matchType: null, targeting: null, searchTerm: null, placement: null, impressions: 0, clicks: 0, cost: 0, sales: 0, orders: 0, units: 0, ...o });

describe('the client ads view', () => {
  const rows = [
    row({ date: '2026-12-01', impressions: 1000, clicks: 50, cost: 500, sales: 2500, orders: 5, units: 6 }),
    row({ date: '2026-12-02', impressions: 800, clicks: 30, cost: 300, sales: 900, orders: 2, units: 2 }),
    row({ date: '2026-12-02', adType: 'SB', campaignId: 'c2', campaignName: 'Brand video', impressions: 4000, clicks: 20, cost: 200, sales: 0 }),
    row({ date: '2026-11-24', period: 'W', campaignId: 'c3', campaignName: 'Old one', cost: 100, sales: 400, orders: 1 }),
  ];
  const before = [row({ date: '2026-11-20', cost: 550, sales: 1900, orders: 4, clicks: 60 })];

  it('adds spend and sales up against the days before', () => {
    const a = adsSummary(rows, before, [], { from: '2026-12-01', to: '2026-12-03' });
    expect(a.now).toMatchObject({ cost: 1100, sales: 3800, orders: 8, acos: 28.95, roas: 3.45 });
    expect(a.delta.cost).toBe(100); expect(a.delta.sales).toBe(100);
    expect(a.delta.acos).toBeCloseTo(0, 1); // 28.95 both times
  });

  it('gives every day of the range a bar and puts an older weekly total on the first day', () => {
    const a = adsSummary(rows, [], [], { from: '2026-12-01', to: '2026-12-03' });
    expect(a.days).toEqual([{ date: '2026-12-01', cost: 600, sales: 2900 }, { date: '2026-12-02', cost: 500, sales: 900 }, { date: '2026-12-03', cost: 0, sales: 0 }]);
    expect(a.weekly).toBe(true);
    expect(a.days.reduce((n, d) => n + d.cost, 0)).toBe(a.now.cost);
  });

  it('lists ad types and campaigns by spend, and search terms by the sales they brought', () => {
    const a = adsSummary(rows, [], [{ term: 'banana chips', impressions: 500, clicks: 30, cost: 200, sales: 1500, orders: 3, units: 3 }, { term: 'kerala snacks', impressions: 900, clicks: 40, cost: 300, sales: 2000, orders: 4, units: 5 }], { from: '2026-12-01', to: '2026-12-03' });
    expect(a.types.map((t) => [t.label, t.cost])).toEqual([['Sponsored Products', 900], ['Sponsored Brands', 200]]);
    expect(a.campaigns.map((c) => c.name)).toEqual(['Chips | Exact', 'Brand video', 'Old one']);
    expect(a.campaigns[0]).toMatchObject({ cost: 800, sales: 3400, acos: 23.53 });
    expect(a.campaigns[1].acos).toBeNull(); // spend with no sales: no made-up ACOS
    expect(a.terms.map((t) => t.term)).toEqual(['kerala snacks', 'banana chips']);
  });

  it('says in plain words what the team changed, counting only what Amazon accepted', () => {
    expect(plainChange('bid', 1)).toBe('Adjusted 1 bid to spend where it sells');
    expect(plainChange('negative', 4)).toBe('Stopped paying for 4 search terms that spent without selling');
    expect(plainChange('budget', 2)).toBe('Changed the daily budget of 2 campaigns');
    expect(plainChange('keyword', 3)).toBe('Added 3 new keywords');
    expect(plainChange('other', 1)).toBe('Made 1 change to the ads');
    expect(doneLines([{ result: { ok: true } }, { result: { ok: false } }, { result: { ok: true } }])).toBe(2);
    expect(doneLines([{}, {}])).toBe(2);
    expect(doneLines(null)).toBe(0);
  });

  it('builds the feed newest day first, ads changes before logged work, inside the days asked for', () => {
    const f = feedOf(
      [{ date: '2026-12-02', title: 'Fixed 12 listings that were suppressed', team: 'OPERATIONS', doneByName: 'Keerthi' }, { date: '2026-11-01', title: 'Too old', team: 'ACCOUNT', doneByName: 'A' }],
      [{ day: '2026-12-02', type: 'negative', items: [{ result: { ok: true } }, { result: { ok: true } }], who: 'Arun' }, { day: '2026-12-03', type: 'bid', items: [{ result: { ok: false } }], who: 'Arun' }, { day: '2026-12-03', type: 'budget', items: [{ result: { ok: true } }], who: null }],
      '2026-12-01', '2026-12-03');
    expect(f.map((d) => d.day)).toEqual(['2026-12-03', '2026-12-02']);
    expect(f[0].items).toEqual([{ title: 'Changed the daily budget of 1 campaign', tag: 'Ads', who: null, ads: true }]); // the refused bid change is left out
    expect(f[1].items.map((i) => i.tag)).toEqual(['Ads', 'Operations']);
  });
});
