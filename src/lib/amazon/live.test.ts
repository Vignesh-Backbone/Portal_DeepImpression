import { describe, it, expect, vi } from 'vitest';

vi.mock('./connection', () => ({ getAccessToken: async () => ({ accessToken: 'tok', clientId: 'cid' }) }));
const { liveTargets, liveCampaigns } = await import('./live');

const account = { profileId: '555', apiHost: 'https://advertising-api-eu.amazon.com', connectionId: 'default' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const opts = { sleep: async () => {}, retries: 0 };

describe('live Amazon reads', () => {
  it('fills SP keyword bids from the ad group default and pages with nextToken', async () => {
    const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (u.endsWith('/sp/adGroups/list')) return json({ adGroups: [{ adGroupId: 'g1', defaultBid: 0.75 }] });
      if (u.endsWith('/sp/keywords/list')) {
        return body.nextToken
          ? json({ keywords: [{ keywordId: 'k2', campaignId: 'c1', adGroupId: 'g1', keywordText: 'boots', matchType: 'PHRASE', state: 'PAUSED', bid: 1.1 }] })
          : json({ keywords: [{ keywordId: 'k1', campaignId: 'c1', adGroupId: 'g1', keywordText: 'shoes', matchType: 'EXACT', state: 'ENABLED' }], nextToken: 'n2' });
      }
      if (u.endsWith('/sp/targets/list')) return json({ targetingClauses: [{ targetId: 't1', campaignId: 'c1', adGroupId: 'g1', expression: [{ type: 'ASIN_SAME_AS', value: 'B0ABC12345' }], expressionType: 'MANUAL', state: 'ENABLED', bid: 0.5 }] });
      if (u.includes('/sb/keywords')) return json({ code: 'UNAUTHORIZED', details: 'no access' }, 403);
      if (u.includes('/sd/targets')) return json([]);
      throw new Error(`unexpected ${u}`);
    });
    const r = await liveTargets(account, {}, { ...opts, fetchImpl: f as unknown as typeof fetch });
    expect(r.targets.find((t) => t.id === 'k1')).toMatchObject({ bid: 0.75, bidIsDefault: true, matchType: 'EXACT', state: 'ENABLED' });
    expect(r.targets.find((t) => t.id === 'k2')).toMatchObject({ bid: 1.1, bidIsDefault: false, state: 'PAUSED' });
    expect(r.targets.find((t) => t.id === 't1')).toMatchObject({ kind: 'target', text: 'ASIN_SAME_AS=B0ABC12345' });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/^SB keywords/);
    // every call is read-only: list endpoints and GETs only
    for (const [u, init] of f.mock.calls) expect(init?.method === 'POST' ? String(u).endsWith('/list') : true).toBe(true);
  });

  it('reads budgets and budget usage', async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/sp/campaigns/list')) return json({ campaigns: [{ campaignId: 'c1', name: 'Shoes', state: 'ENABLED', budget: { budget: 20, budgetType: 'DAILY' } }] });
      if (u.endsWith('/sp/campaigns/budget/usage')) return json({ success: [{ campaignId: 'c1', budgetUsagePercent: 92 }] });
      if (u.endsWith('/sb/v4/campaigns/list')) return json({ campaigns: [] });
      if (u.includes('/sd/campaigns')) return json([{ campaignId: 9, name: 'Display', state: 'paused', budget: 5, budgetType: 'daily' }]);
      throw new Error(`unexpected ${u}`);
    });
    const r = await liveCampaigns(account, { ...opts, fetchImpl: f as unknown as typeof fetch });
    expect(r.warnings).toEqual([]);
    expect(r.campaigns).toEqual([
      { adType: 'SP', campaignId: 'c1', name: 'Shoes', state: 'ENABLED', budget: 20, budgetType: 'DAILY', usagePercent: 92 },
      { adType: 'SD', campaignId: '9', name: 'Display', state: 'PAUSED', budget: 5, budgetType: 'daily', usagePercent: null },
    ]);
  });
});
