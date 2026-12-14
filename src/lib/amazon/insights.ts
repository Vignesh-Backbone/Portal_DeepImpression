import { campaignKey, groupRows, isAsin, median, placementKey, searchTermKey, targetKey, totalOf, type StoredRow } from './aggregate';
import { change, ratios, withRatios, type Totals } from './metrics';
import { budgetCapped, costPerOrder, signalsFor, suggestedBidCut, type Signal } from './playbook';
import type { LiveCampaign, LiveTarget } from './live';

// Builds the answers of the Amazon read tools from stored rows (and live Amazon data). Pure: tested without a database.

type Sort = 'spend' | 'sales' | 'orders' | 'acos' | 'clicks';
const sorter = (by: Sort) => (a: Totals, b: Totals) => {
  if (by === 'acos') return (ratios(b).acos ?? -1) - (ratios(a).acos ?? -1);
  const k = by === 'spend' ? 'cost' : by;
  return b[k] - a[k];
};

/** Account summary: totals and ratios, the change on the previous period, by ad type, and the top campaigns. */
export function buildSummary(rows: StoredRow[], previous: StoredRow[], targetAcos: number, top = 15) {
  const now = totalOf(rows);
  const before = totalOf(previous);
  const r = ratios(now), p = ratios(before);
  const byAdType = (['SP', 'SB', 'SD'] as const).map((t) => ({ adType: t, ...withRatios(totalOf(rows.filter((x) => x.adType === t))) })).filter((x) => x.impressions || x.cost);
  const campaigns = groupRows(rows, campaignKey)
    .sort((a, b) => sorter('spend')(a.totals, b.totals))
    .slice(0, top)
    .map((g) => {
      const acos = ratios(g.totals).acos;
      return {
        adType: g.first.adType, campaignId: g.first.campaignId, campaignName: g.first.campaignName, ...withRatios(g.totals),
        overTarget: acos !== null && acos > targetAcos,
      };
    });
  return {
    totals: withRatios(now),
    previous: withRatios(before),
    changePercent: {
      cost: change(now.cost, before.cost), sales: change(now.sales, before.sales), orders: change(now.orders, before.orders),
      acos: change(r.acos, p.acos), roas: change(r.roas, p.roas), cpc: change(r.cpc, p.cpc), ctr: change(r.ctr, p.ctr), cvr: change(r.cvr, p.cvr),
    },
    byAdType, topCampaigns: campaigns,
    wastedSpend: Math.round(rows.filter((x) => x.level === 'CAMPAIGN' && x.orders === 0).reduce((n, x) => n + x.cost, 0) * 100) / 100,
  };
}

export interface ListOptions { minClicks?: number; sort?: Sort; signal?: Signal | null; limit?: number; campaignId?: string | null; search?: string | null }

/** Search terms with the playbook flags (negative candidate, bid cut, harvest). */
export function buildSearchTerms(rows: StoredRow[], targetAcos: number, accountTotals: Totals, o: ListOptions = {}) {
  const cpo = costPerOrder(accountTotals);
  const q = o.search?.toLowerCase().trim();
  const groups = groupRows(rows.filter((r) => !o.campaignId || r.campaignId === o.campaignId), searchTermKey)
    .filter((g) => g.totals.clicks >= (o.minClicks ?? 0))
    .filter((g) => !q || (g.first.searchTerm ?? '').toLowerCase().includes(q))
    .map((g) => {
      const term = g.first.searchTerm!;
      const isExactKeyword = g.first.matchType === 'EXACT' && (g.first.keywordText ?? '').toLowerCase() === term.toLowerCase();
      const signals = signalsFor({ ...g.totals, kind: 'search_term', isExactKeyword }, targetAcos, cpo);
      return {
        searchTerm: term, isAsin: isAsin(term), adType: g.first.adType,
        campaignId: g.first.campaignId, campaignName: g.first.campaignName, adGroupId: g.first.adGroupId, adGroupName: g.first.adGroupName,
        matchedBy: { targetId: g.first.targetId, keywordText: g.first.keywordText, matchType: g.first.matchType },
        ...withRatios(g.totals), signals,
      };
    })
    .filter((x) => !o.signal || x.signals.includes(o.signal));
  return finish(groups, o, 100);
}

/** Keywords and targets with live bid and state, and the playbook flags (bid cut with a suggested bid, bid raise). */
export function buildTargets(rows: StoredRow[], live: LiveTarget[], targetAcos: number, accountTotals: Totals, o: ListOptions = {}) {
  const cpo = costPerOrder(accountTotals);
  const liveById = new Map(live.map((t) => [`${t.adType}|${t.id}`, t]));
  const groups = groupRows(rows.filter((r) => !o.campaignId || r.campaignId === o.campaignId), targetKey);
  const med = median(groups.map((g) => g.totals.impressions));
  const q = o.search?.toLowerCase().trim();
  const seen = new Set<string>();
  const items = groups
    .filter((g) => g.totals.clicks >= (o.minClicks ?? 0))
    .map((g) => {
      const l = g.first.targetId ? liveById.get(`${g.first.adType}|${g.first.targetId}`) : undefined;
      if (l) seen.add(`${l.adType}|${l.id}`);
      const signals = signalsFor({ ...g.totals, kind: 'target', lowImpressions: g.totals.impressions < med * 0.5 }, targetAcos, cpo);
      const acos = ratios(g.totals).acos;
      return {
        adType: g.first.adType, kind: l?.kind ?? (g.first.keywordText ? 'keyword' : 'target'), targetId: g.first.targetId,
        text: g.first.keywordText ?? g.first.targeting ?? l?.text ?? null, matchType: g.first.matchType ?? l?.matchType ?? null,
        campaignId: g.first.campaignId, campaignName: g.first.campaignName, adGroupId: g.first.adGroupId, adGroupName: g.first.adGroupName,
        live: l ? { state: l.state, bid: l.bid, bidIsDefault: l.bidIsDefault } : null,
        ...withRatios(g.totals), signals,
        suggestedBid: signals.includes('bid_cut') && l?.bid && acos ? suggestedBidCut(l.bid, acos, targetAcos)
          : signals.includes('bid_raise') && l?.bid ? Math.round(l.bid * 1.2 * 100) / 100 : null,
      };
    })
    .filter((x) => !q || (x.text ?? '').toLowerCase().includes(q))
    .filter((x) => !o.signal || x.signals.includes(o.signal));
  const idle = live.filter((t) => t.state === 'ENABLED' && !seen.has(`${t.adType}|${t.id}`) && (!o.campaignId || t.campaignId === o.campaignId)).length;
  return { ...finish(items, o, 100), enabledWithNoData: idle };
}

export function buildPlacements(rows: StoredRow[], targetAcos: number, o: ListOptions = {}) {
  const items = groupRows(rows.filter((r) => !o.campaignId || r.campaignId === o.campaignId), placementKey).map((g) => {
    const acos = ratios(g.totals).acos;
    return {
      adType: g.first.adType, campaignId: g.first.campaignId, campaignName: g.first.campaignName, placement: g.first.placement,
      ...withRatios(g.totals), overTarget: acos !== null && acos > targetAcos,
    };
  });
  return finish(items, { ...o, sort: o.sort ?? 'spend' }, 200);
}

/** Live budgets and today's usage, with spend over the range; flags campaigns that run out of budget at a good ACOS. */
export function buildBudgets(campaigns: LiveCampaign[], rows: StoredRow[], days: number, targetAcos: number) {
  const byId = new Map(groupRows(rows, (r) => (r.campaignId ? `${r.adType}|${r.campaignId}` : null)).map((g) => [g.key, g.totals]));
  return campaigns
    .map((c) => {
      const t = byId.get(`${c.adType}|${c.campaignId}`);
      const acos = t ? ratios(t).acos : null;
      const avgDailySpend = t ? Math.round((t.cost / days) * 100) / 100 : 0;
      return {
        adType: c.adType, campaignId: c.campaignId, name: c.name, state: c.state, budget: c.budget, budgetType: c.budgetType,
        usageTodayPercent: c.usagePercent, avgDailySpend,
        avgSpendVsBudgetPercent: c.budget ? Math.round((avgDailySpend / c.budget) * 100) : null,
        ...(t ? withRatios(t) : {}),
        budgetCappedWinner: budgetCapped(c.usagePercent, acos, targetAcos)
          || (c.budget !== null && avgDailySpend >= c.budget * 0.9 && acos !== null && acos <= targetAcos),
      };
    })
    .sort((a, b) => Number(b.budgetCappedWinner) - Number(a.budgetCappedWinner) || (b.avgDailySpend - a.avgDailySpend));
}

function finish<T extends Totals>(items: T[], o: ListOptions, max: number) {
  const limit = Math.min(o.limit ?? 50, max);
  const sorted = [...items].sort(sorter(o.sort ?? 'spend'));
  return { total: sorted.length, shown: Math.min(limit, sorted.length), items: sorted.slice(0, limit) };
}
