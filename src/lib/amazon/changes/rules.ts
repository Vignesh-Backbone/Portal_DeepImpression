import { z } from 'zod';
import { isAsin } from '../aggregate';

// The rules every Amazon change must pass, enforced in code (not only in the tool descriptions):
//   bids move at most 30% per step, budgets at most 50%, at most 50 items per change, nothing is ever deleted
//   (states are only ENABLED or PAUSED), and every change is previewed with its before and after values first.

export const MAX_ITEMS = 50;
export const MAX_BID_STEP = 0.30;
export const MAX_BUDGET_STEP = 0.50;
export const PREVIEW_MINUTES = 30;
export const UNDO_DAYS = 7;

const adType = z.enum(['SP', 'SB', 'SD']);
const id = z.string().regex(/^\d{1,30}$/, 'Amazon ids are numbers');
const money = z.number().positive().max(100000);
const pct = z.number().min(-100).max(1000);

export const changeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bid'), items: z.array(z.object({ adType, targetId: id, bid: money.optional(), changePercent: pct.optional() })).min(1) }),
  z.object({ type: z.literal('budget'), items: z.array(z.object({ adType, campaignId: id, budget: money.optional(), changePercent: pct.optional() })).min(1) }),
  z.object({ type: z.literal('state'), items: z.array(z.object({ adType, entity: z.enum(['campaign', 'adGroup', 'keyword', 'target']), id, state: z.enum(['ENABLED', 'PAUSED']) })).min(1) }),
  z.object({ type: z.literal('negative'), items: z.array(z.object({
    adType: z.enum(['SP', 'SB']), campaignId: id, adGroupId: id.nullable().optional(),
    keywordText: z.string().trim().min(1).max(80).optional(), matchType: z.enum(['NEGATIVE_EXACT', 'NEGATIVE_PHRASE']).optional(), asin: z.string().trim().optional(),
  })).min(1) }),
  z.object({ type: z.literal('keyword'), items: z.array(z.object({
    adType: z.enum(['SP', 'SB']), campaignId: id, adGroupId: id, keywordText: z.string().trim().min(1).max(80), matchType: z.enum(['EXACT', 'PHRASE', 'BROAD']), bid: money,
  })).min(1) }),
]);
export type ChangeRequest = z.infer<typeof changeSchema>;
export type ChangeType = ChangeRequest['type'];

/** What Amazon says an entity looks like right now. */
export interface Entity {
  adType: 'SP' | 'SB' | 'SD'; entity: 'campaign' | 'adGroup' | 'keyword' | 'target';
  id: string; campaignId: string | null; adGroupId: string | null; name: string;
  state: string; bid: number | null; bidIsDefault?: boolean; budget: number | null;
}
export type Lookup = Map<string, Entity>;
export const entityKey = (adType: string, entity: string, id: string) => `${adType}|${entity}|${id}`;

export interface PlanItem {
  adType: 'SP' | 'SB' | 'SD';
  entity: 'campaign' | 'adGroup' | 'keyword' | 'target' | 'negativeKeyword' | 'campaignNegativeKeyword' | 'negativeAsin';
  id: string | null;          // null until a new keyword/negative is created
  campaignId: string | null; adGroupId: string | null;
  label: string;              // what a person reads in the preview
  field: 'bid' | 'budget' | 'state' | 'create';
  before: number | string | null;
  after: number | string | null;
  create?: { keywordText?: string; matchType?: string; asin?: string; bid?: number };
  result?: { ok: boolean; id?: string; error?: string; skipped?: boolean };
  undo?: { ok: boolean; error?: string; skipped?: boolean };
}

export interface Plan { items: PlanItem[]; problems: string[]; notes: string[] }

const round2 = (n: number) => Math.round(n * 100) / 100;
const step = (before: number, after: number) => Math.abs(after / before - 1);

/** The ids a request needs read from Amazon before it can be planned. */
export function needs(req: ChangeRequest): { adType: Entity['adType']; entity: Entity['entity']; id: string }[] {
  switch (req.type) {
    case 'bid': return req.items.flatMap((i) => [{ adType: i.adType, entity: 'keyword' as const, id: i.targetId }, { adType: i.adType, entity: 'target' as const, id: i.targetId }]);
    case 'budget': return req.items.map((i) => ({ adType: i.adType, entity: 'campaign' as const, id: i.campaignId }));
    case 'state': return req.items.map((i) => ({ adType: i.adType, entity: i.entity, id: i.id }));
    case 'negative': return req.items.flatMap((i) => [{ adType: i.adType, entity: 'campaign' as const, id: i.campaignId }, ...(i.adGroupId ? [{ adType: i.adType, entity: 'adGroup' as const, id: i.adGroupId }] : [])]);
    case 'keyword': return req.items.flatMap((i) => [{ adType: i.adType, entity: 'campaign' as const, id: i.campaignId }, { adType: i.adType, entity: 'adGroup' as const, id: i.adGroupId }]);
  }
}

/** Turns a request into before/after items, or the reasons it breaks a rule. Nothing is sent to Amazon here. */
export function planChange(req: ChangeRequest, live: Lookup): Plan {
  const problems: string[] = [];
  const notes: string[] = [];
  const items: PlanItem[] = [];
  if (req.items.length > MAX_ITEMS) return { items, problems: [`At most ${MAX_ITEMS} items per change (got ${req.items.length}). Split it.`], notes };
  const seen = new Set<string>();
  const dup = (k: string, n: number) => { if (seen.has(k)) { problems.push(`Item ${n}: listed twice.`); return true; } seen.add(k); return false; };

  req.items.forEach((raw, idx) => {
    const n = idx + 1;
    if (req.type === 'bid') {
      const i = raw as Extract<ChangeRequest, { type: 'bid' }>['items'][number];
      if (dup(`${i.adType}|${i.targetId}`, n)) return;
      const e = live.get(entityKey(i.adType, 'keyword', i.targetId)) ?? live.get(entityKey(i.adType, 'target', i.targetId));
      if (!e) { problems.push(`Item ${n}: no ${i.adType} keyword or target ${i.targetId} in this account.`); return; }
      if (e.state === 'ARCHIVED') { problems.push(`Item ${n}: "${e.name}" is archived.`); return; }
      if (e.bid === null) { problems.push(`Item ${n}: "${e.name}" has no bid Desk can read.`); return; }
      if ((i.bid === undefined) === (i.changePercent === undefined)) { problems.push(`Item ${n}: give either bid or changePercent.`); return; }
      const after = round2(i.bid ?? e.bid * (1 + i.changePercent! / 100));
      if (after <= 0) { problems.push(`Item ${n}: the new bid must be above 0.`); return; }
      if (step(e.bid, after) > MAX_BID_STEP + 0.005) { problems.push(`Item ${n}: "${e.name}" ${e.bid} -> ${after} is a ${Math.round(step(e.bid, after) * 100)}% move; bids move at most 30% per step.`); return; }
      if (after === e.bid) { notes.push(`Item ${n}: "${e.name}" already has bid ${after}; left out.`); return; }
      if (e.bidIsDefault) notes.push(`Item ${n}: "${e.name}" used its ad group's default bid (${e.bid}); it gets a bid of its own.`);
      items.push({ adType: e.adType, entity: e.entity, id: e.id, campaignId: e.campaignId, adGroupId: e.adGroupId, label: e.name, field: 'bid', before: e.bid, after });
    } else if (req.type === 'budget') {
      const i = raw as Extract<ChangeRequest, { type: 'budget' }>['items'][number];
      if (dup(`${i.adType}|${i.campaignId}`, n)) return;
      const e = live.get(entityKey(i.adType, 'campaign', i.campaignId));
      if (!e) { problems.push(`Item ${n}: no ${i.adType} campaign ${i.campaignId} in this account.`); return; }
      if (e.budget === null) { problems.push(`Item ${n}: campaign "${e.name}" has no daily budget Desk can read.`); return; }
      if ((i.budget === undefined) === (i.changePercent === undefined)) { problems.push(`Item ${n}: give either budget or changePercent.`); return; }
      const after = round2(i.budget ?? e.budget * (1 + i.changePercent! / 100));
      if (step(e.budget, after) > MAX_BUDGET_STEP + 0.005) { problems.push(`Item ${n}: "${e.name}" budget ${e.budget} -> ${after} is a ${Math.round(step(e.budget, after) * 100)}% move; budgets move at most 50% per step.`); return; }
      if (after === e.budget) { notes.push(`Item ${n}: "${e.name}" already has budget ${after}; left out.`); return; }
      items.push({ adType: e.adType, entity: 'campaign', id: e.id, campaignId: e.id, adGroupId: null, label: e.name, field: 'budget', before: e.budget, after });
    } else if (req.type === 'state') {
      const i = raw as Extract<ChangeRequest, { type: 'state' }>['items'][number];
      if (dup(`${i.adType}|${i.entity}|${i.id}`, n)) return;
      if (i.adType === 'SB' && i.entity === 'target') { problems.push(`Item ${n}: Sponsored Brands product targets are not supported yet.`); return; }
      const e = live.get(entityKey(i.adType, i.entity, i.id));
      if (!e) { problems.push(`Item ${n}: no ${i.adType} ${i.entity} ${i.id} in this account.`); return; }
      if (e.state === 'ARCHIVED') { problems.push(`Item ${n}: "${e.name}" is archived and stays so (Desk never deletes or restores archived items).`); return; }
      if (e.state === i.state) { notes.push(`Item ${n}: "${e.name}" is already ${i.state}; left out.`); return; }
      items.push({ adType: e.adType, entity: e.entity, id: e.id, campaignId: e.campaignId, adGroupId: e.adGroupId, label: e.name, field: 'state', before: e.state, after: i.state });
    } else if (req.type === 'negative') {
      const i = raw as Extract<ChangeRequest, { type: 'negative' }>['items'][number];
      const camp = live.get(entityKey(i.adType, 'campaign', i.campaignId));
      if (!camp) { problems.push(`Item ${n}: no ${i.adType} campaign ${i.campaignId} in this account.`); return; }
      const group = i.adGroupId ? live.get(entityKey(i.adType, 'adGroup', i.adGroupId)) : null;
      if (i.adGroupId && (!group || group.campaignId !== i.campaignId)) { problems.push(`Item ${n}: ad group ${i.adGroupId} is not in campaign "${camp.name}".`); return; }
      if (!!i.keywordText === !!i.asin) { problems.push(`Item ${n}: give either keywordText or asin.`); return; }
      if (i.asin) {
        const asin = i.asin.toUpperCase();
        if (!isAsin(asin)) { problems.push(`Item ${n}: "${i.asin}" is not an ASIN.`); return; }
        if (i.adType !== 'SP' || !i.adGroupId) { problems.push(`Item ${n}: ASIN negatives are supported for Sponsored Products ad groups (give adGroupId).`); return; }
        if (dup(`asin|${i.adGroupId}|${asin}`, n)) return;
        items.push({ adType: 'SP', entity: 'negativeAsin', id: null, campaignId: i.campaignId, adGroupId: i.adGroupId, label: `${camp.name} / ${group!.name}: negative ASIN ${asin}`, field: 'create', before: null, after: 'ENABLED', create: { asin } });
      } else {
        const matchType = i.matchType ?? 'NEGATIVE_EXACT';
        if (i.adType === 'SB' && !i.adGroupId) { problems.push(`Item ${n}: Sponsored Brands negatives need an adGroupId.`); return; }
        if (dup(`kw|${i.campaignId}|${i.adGroupId ?? ''}|${i.keywordText!.toLowerCase()}|${matchType}`, n)) return;
        items.push({
          adType: i.adType, entity: i.adGroupId ? 'negativeKeyword' : 'campaignNegativeKeyword', id: null, campaignId: i.campaignId, adGroupId: i.adGroupId ?? null,
          label: `${camp.name}${group ? ` / ${group.name}` : ' (whole campaign)'}: ${matchType === 'NEGATIVE_EXACT' ? 'negative exact' : 'negative phrase'} "${i.keywordText}"`,
          field: 'create', before: null, after: 'ENABLED', create: { keywordText: i.keywordText!, matchType },
        });
      }
    } else {
      const i = raw as Extract<ChangeRequest, { type: 'keyword' }>['items'][number];
      const camp = live.get(entityKey(i.adType, 'campaign', i.campaignId));
      const group = live.get(entityKey(i.adType, 'adGroup', i.adGroupId));
      if (!camp) { problems.push(`Item ${n}: no ${i.adType} campaign ${i.campaignId} in this account.`); return; }
      if (!group || group.campaignId !== i.campaignId) { problems.push(`Item ${n}: ad group ${i.adGroupId} is not in campaign "${camp.name}".`); return; }
      if (i.keywordText.split(/\s+/).length > 10) { problems.push(`Item ${n}: keywords have at most 10 words.`); return; }
      if (dup(`${i.adGroupId}|${i.keywordText.toLowerCase()}|${i.matchType}`, n)) return;
      items.push({ adType: i.adType, entity: 'keyword', id: null, campaignId: i.campaignId, adGroupId: i.adGroupId, label: `${camp.name} / ${group.name}: ${i.matchType.toLowerCase()} "${i.keywordText}" at ${i.bid}`, field: 'create', before: null, after: 'ENABLED', create: { keywordText: i.keywordText, matchType: i.matchType, bid: i.bid } });
    }
  });
  if (!items.length && !problems.length) problems.push('Nothing to change: every item already has the value asked for.');
  return { items, problems, notes };
}

/** Is Amazon still showing the value the preview (or the change) was based on? */
export function stillMatches(item: PlanItem, e: Entity | undefined, which: 'before' | 'after'): boolean {
  if (item.field === 'create' || !e) return item.field === 'create';
  const want = item[which];
  const now = item.field === 'bid' ? e.bid : item.field === 'budget' ? e.budget : e.state;
  return typeof want === 'number' ? Math.abs(Number(now) - want) < 0.005 : now === want;
}

/** One line per change, for the preview, the log and Slack. */
export function describe(type: ChangeType, items: PlanItem[], currency: string): string {
  const what = { bid: 'bid change', budget: 'budget change', state: 'pause/enable', negative: 'new negative', keyword: 'new keyword' }[type];
  const lines = items.slice(0, 3).map((i) => (i.field === 'create' ? i.label : `${i.label}: ${i.before} -> ${i.after}${i.field === 'state' ? '' : ` ${currency}`}`));
  return `${items.length} ${what}${items.length === 1 ? '' : 's'}: ${lines.join('; ')}${items.length > 3 ? `; +${items.length - 3} more` : ''}`;
}
