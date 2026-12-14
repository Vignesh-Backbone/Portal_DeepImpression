import { describe, it, expect } from 'vitest';
import { changeSchema, entityKey, planChange, stillMatches, describe as describeChange, type Entity, type Lookup, type ChangeRequest } from './rules';
import { callsFor } from './amazon';
import { buildChangeSummary } from './slack';

const ent = (e: Partial<Entity> & Pick<Entity, 'entity' | 'id'>): Entity => ({ adType: 'SP', campaignId: '100', adGroupId: '200', name: e.id, state: 'ENABLED', bid: null, budget: null, ...e });
const lookup = (...es: Entity[]): Lookup => new Map(es.map((e) => [entityKey(e.adType, e.entity, e.id), e]));
const req = (r: unknown) => changeSchema.parse(r) as ChangeRequest;

describe('change rules', () => {
  const live = lookup(
    ent({ entity: 'keyword', id: '11', name: 'shoes (exact)', bid: 1 }),
    ent({ entity: 'target', id: '12', name: 'asin', bid: 2, bidIsDefault: true }),
    ent({ entity: 'campaign', id: '100', name: 'Shoes SP', budget: 50, campaignId: '100', adGroupId: null }),
    ent({ entity: 'adGroup', id: '200', name: 'Group' }),
    ent({ entity: 'keyword', id: '13', name: 'old', bid: 1, state: 'ARCHIVED' }),
  );

  it('allows a bid step up to 30% and refuses more', () => {
    const ok = planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '11', changePercent: -30 }, { adType: 'SP', targetId: '12', bid: 2.5 }] }), live);
    expect(ok.problems).toEqual([]);
    expect(ok.items.map((i) => [i.before, i.after])).toEqual([[1, 0.7], [2, 2.5]]);
    expect(ok.notes[0]).toMatch(/default bid/);
    const tooMuch = planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 1.5 }] }), live);
    expect(tooMuch.problems[0]).toMatch(/50% move; bids move at most 30%/);
  });

  it('allows a budget step up to 50%', () => {
    expect(planChange(req({ type: 'budget', items: [{ adType: 'SP', campaignId: '100', changePercent: 50 }] }), live).items[0]).toMatchObject({ before: 50, after: 75 });
    expect(planChange(req({ type: 'budget', items: [{ adType: 'SP', campaignId: '100', budget: 80 }] }), live).problems[0]).toMatch(/at most 50%/);
  });

  it('caps a change at 50 items and refuses duplicates, archived items and unknown ids', () => {
    const many = Array.from({ length: 51 }, () => ({ adType: 'SP', targetId: '11', bid: 1.1 }));
    expect(planChange(req({ type: 'bid', items: many }), live).problems[0]).toMatch(/At most 50 items/);
    expect(planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 1.1 }, { adType: 'SP', targetId: '11', bid: 1.2 }] }), live).problems[0]).toMatch(/listed twice/);
    expect(planChange(req({ type: 'state', items: [{ adType: 'SP', entity: 'keyword', id: '13', state: 'ENABLED' }] }), live).problems[0]).toMatch(/archived/);
    expect(planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '99', bid: 1 }] }), live).problems[0]).toMatch(/no SP keyword or target 99/);
  });

  it('never deletes: states are only ENABLED or PAUSED', () => {
    expect(changeSchema.safeParse({ type: 'state', items: [{ adType: 'SP', entity: 'campaign', id: '100', state: 'ARCHIVED' }] }).success).toBe(false);
    expect(changeSchema.safeParse({ type: 'delete', items: [{}] }).success).toBe(false);
    const p = planChange(req({ type: 'state', items: [{ adType: 'SP', entity: 'campaign', id: '100', state: 'PAUSED' }] }), live);
    expect(p.items[0]).toMatchObject({ field: 'state', before: 'ENABLED', after: 'PAUSED' });
  });

  it('plans negatives and keywords inside the right campaign and ad group', () => {
    const n = planChange(req({ type: 'negative', items: [
      { adType: 'SP', campaignId: '100', adGroupId: '200', keywordText: 'free shoes', matchType: 'NEGATIVE_PHRASE' },
      { adType: 'SP', campaignId: '100', keywordText: 'cheap' },
      { adType: 'SP', campaignId: '100', adGroupId: '200', asin: 'b0abc12345' },
    ] }), live);
    expect(n.problems).toEqual([]);
    expect(n.items.map((i) => i.entity)).toEqual(['negativeKeyword', 'campaignNegativeKeyword', 'negativeAsin']);
    expect(n.items[2].create).toEqual({ asin: 'B0ABC12345' });
    expect(planChange(req({ type: 'negative', items: [{ adType: 'SP', campaignId: '100', adGroupId: '200', asin: 'shoes' }] }), live).problems[0]).toMatch(/not an ASIN/);
    const wrongGroup = lookup(...live.values(), ent({ entity: 'adGroup', id: '201', campaignId: '999' }));
    expect(planChange(req({ type: 'keyword', items: [{ adType: 'SP', campaignId: '100', adGroupId: '201', keywordText: 'x', matchType: 'EXACT', bid: 1 }] }), wrongGroup).problems[0]).toMatch(/not in campaign/);
  });

  it('checks values against Amazon before apply and before undo', () => {
    const [item] = planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 1.2 }] }), live).items;
    expect(stillMatches(item, ent({ entity: 'keyword', id: '11', bid: 1 }), 'before')).toBe(true);
    expect(stillMatches(item, ent({ entity: 'keyword', id: '11', bid: 0.9 }), 'before')).toBe(false);
    expect(stillMatches(item, ent({ entity: 'keyword', id: '11', bid: 1.2 }), 'after')).toBe(true);
    expect(describeChange('bid', [item], 'INR')).toBe('1 bid change: shoes (exact): 1 -> 1.2 INR');
  });
});

describe('Amazon calls', () => {
  it('sends SP bids as a PUT and undoes them with the before values', () => {
    const items = planChange(req({ type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 1.2 }] }), lookup(ent({ entity: 'keyword', id: '11', bid: 1 }))).items;
    const [apply] = callsFor(items, 'apply');
    expect(apply).toMatchObject({ path: '/sp/keywords', method: 'PUT', body: { keywords: [{ keywordId: '11', bid: 1.2 }] } });
    expect(callsFor(items, 'undo')[0].body).toEqual({ keywords: [{ keywordId: '11', bid: 1 }] });
    expect(apply.parse({ keywords: { success: [{ index: 0, keywordId: '11' }], error: [] } })).toEqual([{ ok: true, id: '11' }]);
    expect(apply.parse({ keywords: { success: [], error: [{ index: 0, errors: [{ errorType: 'x', bidValueError: { message: 'Bid too low' } }] }] } })).toEqual([{ ok: false, error: 'Bid too low' }]);
  });

  it('uses the SB and SD formats, with lower-case states', () => {
    const sb = callsFor([{ adType: 'SB', entity: 'campaign', id: '5', campaignId: '5', adGroupId: null, label: 'b', field: 'budget', before: 10, after: 12 }], 'apply')[0];
    expect(sb).toMatchObject({ path: '/sb/v4/campaigns', body: { campaigns: [{ campaignId: '5', budget: 12 }] } });
    const sd = callsFor([{ adType: 'SD', entity: 'campaign', id: '6', campaignId: '6', adGroupId: null, label: 'd', field: 'state', before: 'ENABLED', after: 'PAUSED' }], 'apply')[0];
    expect(sd).toMatchObject({ path: '/sd/campaigns', method: 'PUT', body: [{ campaignId: 6, state: 'paused' }] });
    expect(sd.parse([{ code: 'SUCCESS', campaignId: 6 }])).toEqual([{ ok: true, id: '6' }]);
  });

  it('pauses added keywords on undo and archives only negatives Desk added', () => {
    const kw = { adType: 'SP' as const, entity: 'keyword' as const, id: '77', campaignId: '1', adGroupId: '2', label: 'k', field: 'create' as const, before: null, after: 'ENABLED', create: { keywordText: 'x', matchType: 'EXACT', bid: 1 } };
    expect(callsFor([kw], 'undo')[0]).toMatchObject({ path: '/sp/keywords', method: 'PUT', body: { keywords: [{ keywordId: '77', state: 'PAUSED' }] } });
    const neg = { ...kw, entity: 'negativeKeyword' as const, create: { keywordText: 'x', matchType: 'NEGATIVE_EXACT' } };
    expect(callsFor([neg], 'apply')[0]).toMatchObject({ path: '/sp/negativeKeywords', method: 'POST' });
    expect(callsFor([neg], 'undo')[0]).toMatchObject({ path: '/sp/negativeKeywords/delete', body: { negativeKeywordIdFilter: { include: ['77'] } } });
  });
});

describe('Slack summary', () => {
  it('groups the day by client, and says nothing on a quiet day', () => {
    expect(buildChangeSummary('2026-12-13', [])).toBeNull();
    const m = buildChangeSummary('2026-12-13', [
      { accountName: 'Hoi Polloi IN', clientName: 'Hoi Polloi', status: 'APPLIED', summary: '2 bid changes', who: 'Anu' },
      { accountName: 'Exint UAE', clientName: 'Exint & Kyont', status: 'UNDONE', summary: '1 new negative', who: 'Ravi', undoneBy: 'Ravi' },
    ])!;
    expect(m.text).toContain('*Hoi Polloi*\n• Hoi Polloi IN: 2 bid changes - applied by Anu');
    expect(m.text).toContain('undone by Ravi');
  });
});
