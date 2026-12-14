import { describe, it, expect, vi } from 'vitest';
import { ratios, change, zero } from './metrics';
import { signalsFor, suggestedBidCut, budgetCapped, costPerOrder } from './playbook';
import { buildSummary, buildSearchTerms, buildTargets, buildPlacements, buildBudgets } from './insights';
import { isAsin, median, type StoredRow } from './aggregate';
import type { LiveTarget, LiveCampaign } from './live';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { previousRange } = await import('./read');

const row = (o: Partial<StoredRow>): StoredRow => ({
  date: '2026-12-10', period: 'D', adType: 'SP', level: 'CAMPAIGN', campaignId: 'c1', campaignName: 'Camp 1', adGroupId: 'g1', adGroupName: 'G1',
  targetId: null, keywordText: null, matchType: null, targeting: null, searchTerm: null, placement: null,
  impressions: 1000, clicks: 10, cost: 10, sales: 40, orders: 2, units: 2, ...o,
});

describe('metrics', () => {
  it('computes ACOS, ROAS, CPC, CTR, CVR and leaves blanks for divide-by-zero', () => {
    expect(ratios({ impressions: 1000, clicks: 20, cost: 30, sales: 100, orders: 4, units: 5 })).toEqual({ acos: 30, roas: 3.33, cpc: 1.5, ctr: 2, cvr: 20 });
    expect(ratios(zero())).toEqual({ acos: null, roas: null, cpc: null, ctr: null, cvr: null });
    expect(change(36, 30)).toBe(20);
    expect(change(5, 0)).toBeNull();
  });

  it('compares with the previous period of the same length', () => {
    expect(previousRange({ from: '2026-12-01', to: '2026-12-10' })).toEqual({ from: '2026-11-21', to: '2026-11-30' });
  });
});

describe('playbook signals', () => {
  const base = { impressions: 500, clicks: 12, cost: 20, sales: 0, orders: 0, units: 0 };
  it('flags spend without orders as a negative candidate', () => {
    expect(signalsFor({ ...base, kind: 'search_term' }, 30, 15)).toEqual(['negative_candidate']);
    expect(signalsFor({ ...base, clicks: 3, cost: 5, kind: 'search_term' }, 30, 15)).toEqual([]); // too little to judge
    expect(signalsFor({ ...base, clicks: 3, cost: 16, kind: 'search_term' }, 30, 15)).toEqual(['negative_candidate']); // above cost per order
  });
  it('cuts bids above target ACOS, raises low-impression winners, harvests converting terms', () => {
    expect(signalsFor({ ...base, sales: 40, orders: 2, kind: 'target' }, 30, 15)).toEqual(['bid_cut']); // 50% ACOS
    expect(signalsFor({ ...base, cost: 10, sales: 100, orders: 3, kind: 'target', lowImpressions: true }, 30, 15)).toEqual(['bid_raise']);
    expect(signalsFor({ ...base, cost: 10, sales: 100, orders: 3, kind: 'search_term' }, 30, 15)).toEqual(['harvest_candidate']);
    expect(signalsFor({ ...base, cost: 10, sales: 100, orders: 3, kind: 'search_term', isExactKeyword: true }, 30, 15)).toEqual([]);
  });
  it('never suggests more than a 30% bid cut', () => {
    expect(suggestedBidCut(1, 60, 30)).toBe(0.7);
    expect(suggestedBidCut(1, 40, 30)).toBe(0.75);
  });
  it('spots budget-capped winners and the cost per order', () => {
    expect(budgetCapped(95, 20, 30)).toBe(true);
    expect(budgetCapped(95, 40, 30)).toBe(false);
    expect(budgetCapped(null, 20, 30)).toBe(false);
    expect(costPerOrder({ ...zero(), cost: 30, orders: 3 })).toBe(10);
  });
  it('recognises ASINs and takes medians', () => {
    expect(isAsin('B0ABC12345')).toBe(true);
    expect(isAsin('kids shoes')).toBe(false);
    expect(median([1, 9, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});

describe('builders', () => {
  it('summarises an account against the previous period, by ad type and campaign', () => {
    const now = [row({}), row({ date: '2026-12-11' }), row({ adType: 'SB', campaignId: 'c2', campaignName: 'Brand', cost: 30, sales: 30, orders: 1 })];
    const before = [row({ date: '2026-11-30', cost: 10, sales: 20 })];
    const s = buildSummary(now, before, 30);
    expect(s.totals).toMatchObject({ cost: 50, sales: 110, orders: 5, acos: 45.45 });
    expect(s.changePercent.cost).toBe(400);
    expect(s.byAdType.map((x) => x.adType)).toEqual(['SP', 'SB']);
    expect(s.topCampaigns[0]).toMatchObject({ campaignName: 'Brand', overTarget: true });
    expect(s.topCampaigns[1]).toMatchObject({ campaignName: 'Camp 1', cost: 20, overTarget: false });
  });

  it('adds a search term up across days and flags it', () => {
    const rows = [
      row({ level: 'SEARCH_TERM', searchTerm: 'Red Shoes', keywordText: 'shoes', matchType: 'BROAD', clicks: 8, cost: 8, sales: 0, orders: 0 }),
      row({ level: 'SEARCH_TERM', searchTerm: 'red shoes', keywordText: 'shoes', matchType: 'BROAD', date: '2026-12-11', clicks: 6, cost: 6, sales: 0, orders: 0 }),
      row({ level: 'SEARCH_TERM', searchTerm: 'b0abc12345', keywordText: 'shoes', matchType: 'BROAD', cost: 2, sales: 50, orders: 2 }),
    ];
    const r = buildSearchTerms(rows, 30, { ...zero(), cost: 100, orders: 10 });
    expect(r.total).toBe(2);
    expect(r.items[0]).toMatchObject({ clicks: 14, cost: 14, signals: ['negative_candidate'] });
    expect(r.items[1]).toMatchObject({ isAsin: true, signals: ['harvest_candidate'] });
    expect(buildSearchTerms(rows, 30, zero(), { signal: 'harvest_candidate' }).total).toBe(1);
    expect(buildSearchTerms(rows, 30, zero(), { search: 'RED' }).total).toBe(1);
  });

  it('joins keywords with their live bid and suggests a capped cut', () => {
    const rows = [
      row({ level: 'TARGET', targetId: 'k1', keywordText: 'shoes', matchType: 'EXACT', clicks: 20, cost: 30, sales: 50, orders: 2, impressions: 3000 }),
      row({ level: 'TARGET', targetId: 'k2', keywordText: 'boots', matchType: 'EXACT', clicks: 10, cost: 5, sales: 100, orders: 3, impressions: 100 }),
      row({ level: 'TARGET', targetId: 'k3', keywordText: 'sandals', matchType: 'PHRASE', clicks: 4, cost: 2, sales: 0, orders: 0, impressions: 2000 }),
    ];
    const live: LiveTarget[] = [
      { adType: 'SP', kind: 'keyword', id: 'k1', campaignId: 'c1', adGroupId: 'g1', text: 'shoes', matchType: 'EXACT', state: 'ENABLED', bid: 2, bidIsDefault: false },
      { adType: 'SP', kind: 'keyword', id: 'k2', campaignId: 'c1', adGroupId: 'g1', text: 'boots', matchType: 'EXACT', state: 'ENABLED', bid: 1, bidIsDefault: true },
      { adType: 'SP', kind: 'keyword', id: 'k9', campaignId: 'c1', adGroupId: 'g1', text: 'idle', matchType: 'EXACT', state: 'ENABLED', bid: 1, bidIsDefault: false },
    ];
    const r = buildTargets(rows, live, 30, zero());
    const k1 = r.items.find((x) => x.targetId === 'k1')!;
    expect(k1).toMatchObject({ live: { state: 'ENABLED', bid: 2 }, signals: ['bid_cut'], suggestedBid: 1.4 }); // 60% ACOS -> capped at -30%
    expect(r.items.find((x) => x.targetId === 'k2')).toMatchObject({ signals: ['bid_raise'], suggestedBid: 1.2, live: { bidIsDefault: true } });
    expect(r.enabledWithNoData).toBe(1);
  });

  it('groups placements per campaign', () => {
    const rows = [row({ level: 'PLACEMENT', placement: 'Top of Search on-Amazon' }), row({ level: 'PLACEMENT', placement: 'Top of Search on-Amazon', date: '2026-12-11' }), row({ level: 'PLACEMENT', placement: 'Detail Page on-Amazon', cost: 30, sales: 30 })];
    const r = buildPlacements(rows, 30);
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ placement: 'Detail Page on-Amazon', overTarget: true });
  });

  it('flags budget-capped winners from live usage or average spend', () => {
    const camps: LiveCampaign[] = [
      { adType: 'SP', campaignId: 'c1', name: 'Winner', state: 'ENABLED', budget: 10, budgetType: 'DAILY', usagePercent: null },
      { adType: 'SP', campaignId: 'c2', name: 'Loser', state: 'ENABLED', budget: 10, budgetType: 'DAILY', usagePercent: 100 },
      { adType: 'SP', campaignId: 'c3', name: 'Idle', state: 'PAUSED', budget: 5, budgetType: 'DAILY', usagePercent: null },
    ];
    const rows = Array.from({ length: 7 }, (_, i) => [
      row({ campaignId: 'c1', date: `2026-12-0${i + 1}`, cost: 9.5, sales: 50, orders: 2 }),
      row({ campaignId: 'c2', date: `2026-12-0${i + 1}`, cost: 10, sales: 10, orders: 1 }),
    ]).flat();
    const r = buildBudgets(camps, rows, 7, 30);
    expect(r[0]).toMatchObject({ name: 'Winner', budgetCappedWinner: true, avgDailySpend: 9.5, avgSpendVsBudgetPercent: 95 });
    expect(r.find((x) => x.name === 'Loser')!.budgetCappedWinner).toBe(false);
    expect(r.find((x) => x.name === 'Idle')!.avgDailySpend).toBe(0);
  });
});
