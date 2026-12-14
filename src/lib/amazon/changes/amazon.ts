import { adsRequest, AmazonApiError, type CallOptions } from '../api';
import { getAccessToken } from '../connection';
import { entityKey, type Entity, type Lookup, type PlanItem } from './rules';

// Reads the exact entities a change touches, and sends the change to Amazon. Writes only ever update a bid, budget
// or state (ENABLED/PAUSED) or create a keyword or negative. The one archive call is undoing a negative Desk itself
// added in the same change; nothing else is ever archived or deleted.

export interface WriteAccount { profileId: string; apiHost: string; connectionId: string }
type Ctx = { host: string; accessToken: string; clientId: string; profileId: string };

const T = {
  spCampaign: 'application/vnd.spCampaign.v3+json',
  spAdGroup: 'application/vnd.spAdGroup.v3+json',
  spKeyword: 'application/vnd.spKeyword.v3+json',
  spTarget: 'application/vnd.spTargetingClause.v3+json',
  spNegKeyword: 'application/vnd.spNegativeKeyword.v3+json',
  spCampNegKeyword: 'application/vnd.spCampaignNegativeKeyword.v3+json',
  spNegTarget: 'application/vnd.spNegativeTargetingClause.v3+json',
  sbCampaign: 'application/vnd.sbcampaignresource.v4+json',
  sbAdGroup: 'application/vnd.sbadgroupresource.v4+json',
};

async function ctx(a: WriteAccount): Promise<Ctx> {
  const t = await getAccessToken(a.connectionId);
  return { host: a.apiHost, accessToken: t.accessToken, clientId: t.clientId, profileId: a.profileId };
}

const up = (s: unknown) => String(s ?? '').toUpperCase();
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ── Reading ───────────────────────────────────────────────────────────────────

type Need = { adType: Entity['adType']; entity: Entity['entity']; id: string };

async function spList(c: Ctx, path: string, type: string, field: string, filterName: string, ids: string[], opts?: CallOptions) {
  if (!ids.length) return [];
  const { data } = await adsRequest<Record<string, unknown>>({ ...c, path, method: 'POST', contentType: type, accept: type, body: { [filterName]: { include: ids }, maxResults: 1000, includeExtendedDataFields: false } }, opts);
  return (data?.[field] as Record<string, unknown>[]) ?? [];
}

async function getList(c: Ctx, path: string, filter: string, ids: string[], opts?: CallOptions) {
  if (!ids.length) return [];
  const { data } = await adsRequest<Record<string, unknown>[]>({ ...c, path: `${path}?${filter}=${ids.join(',')}&stateFilter=enabled,paused,archived` }, opts);
  return Array.isArray(data) ? data : [];
}

/** Reads every entity the change needs. A missing entity is simply absent from the map. */
export async function readEntities(a: WriteAccount, need: Need[], opts?: CallOptions): Promise<Lookup> {
  const c = await ctx(a);
  const ids = (adType: string, entity: string) => [...new Set(need.filter((n) => n.adType === adType && n.entity === entity).map((n) => n.id))];
  const out: Lookup = new Map();
  const put = (e: Entity) => out.set(entityKey(e.adType, e.entity, e.id), e);

  // SP
  const spGroups = await spList(c, '/sp/adGroups/list', T.spAdGroup, 'adGroups', 'adGroupIdFilter', ids('SP', 'adGroup'), opts);
  const spKeywords = await spList(c, '/sp/keywords/list', T.spKeyword, 'keywords', 'keywordIdFilter', ids('SP', 'keyword'), opts);
  const spTargets = await spList(c, '/sp/targets/list', T.spTarget, 'targetingClauses', 'targetIdFilter', ids('SP', 'target'), opts);
  // default bids of the ad groups of keywords/targets without their own bid
  const missingGroups = [...new Set([...spKeywords, ...spTargets].filter((k) => num(k.bid) === null).map((k) => String(k.adGroupId)))]
    .filter((g) => !spGroups.some((x) => String(x.adGroupId) === g));
  const allGroups = [...spGroups, ...(await spList(c, '/sp/adGroups/list', T.spAdGroup, 'adGroups', 'adGroupIdFilter', missingGroups, opts))];
  const defaultBid = new Map(allGroups.map((g) => [String(g.adGroupId), num(g.defaultBid)]));
  for (const g of spGroups) put({ adType: 'SP', entity: 'adGroup', id: String(g.adGroupId), campaignId: String(g.campaignId), adGroupId: String(g.adGroupId), name: String(g.name ?? g.adGroupId), state: up(g.state), bid: num(g.defaultBid), budget: null });
  for (const k of spKeywords) {
    const own = num(k.bid);
    put({ adType: 'SP', entity: 'keyword', id: String(k.keywordId), campaignId: String(k.campaignId), adGroupId: String(k.adGroupId), name: `${k.keywordText} (${String(k.matchType ?? '').toLowerCase()})`, state: up(k.state), bid: own ?? defaultBid.get(String(k.adGroupId)) ?? null, bidIsDefault: own === null, budget: null });
  }
  for (const t of spTargets) {
    const own = num(t.bid);
    const expr = Array.isArray(t.expression) ? (t.expression as { type?: string; value?: unknown }[]).map((x) => (x.value !== undefined ? `${x.type}=${x.value}` : x.type)).join(' ') : String(t.targetId);
    put({ adType: 'SP', entity: 'target', id: String(t.targetId), campaignId: String(t.campaignId), adGroupId: String(t.adGroupId), name: expr, state: up(t.state), bid: own ?? defaultBid.get(String(t.adGroupId)) ?? null, bidIsDefault: own === null, budget: null });
  }
  for (const x of await spList(c, '/sp/campaigns/list', T.spCampaign, 'campaigns', 'campaignIdFilter', ids('SP', 'campaign'), opts)) {
    put({ adType: 'SP', entity: 'campaign', id: String(x.campaignId), campaignId: String(x.campaignId), adGroupId: null, name: String(x.name ?? x.campaignId), state: up(x.state), bid: null, budget: num((x.budget as { budget?: unknown })?.budget) });
  }

  // SB
  for (const x of await spList(c, '/sb/v4/campaigns/list', T.sbCampaign, 'campaigns', 'campaignIdFilter', ids('SB', 'campaign'), opts)) {
    put({ adType: 'SB', entity: 'campaign', id: String(x.campaignId), campaignId: String(x.campaignId), adGroupId: null, name: String(x.name ?? x.campaignId), state: up(x.state), bid: null, budget: num(x.budget) });
  }
  for (const x of await spList(c, '/sb/v4/adGroups/list', T.sbAdGroup, 'adGroups', 'adGroupIdFilter', ids('SB', 'adGroup'), opts)) {
    put({ adType: 'SB', entity: 'adGroup', id: String(x.adGroupId), campaignId: String(x.campaignId), adGroupId: String(x.adGroupId), name: String(x.name ?? x.adGroupId), state: up(x.state), bid: null, budget: null });
  }
  for (const k of await getList(c, '/sb/keywords', 'keywordIdFilter', ids('SB', 'keyword'), opts)) {
    put({ adType: 'SB', entity: 'keyword', id: String(k.keywordId), campaignId: String(k.campaignId), adGroupId: String(k.adGroupId), name: `${k.keywordText} (${String(k.matchType ?? '').toLowerCase()})`, state: up(k.state), bid: num(k.bid), budget: null });
  }

  // SD
  for (const x of await getList(c, '/sd/campaigns', 'campaignIdFilter', ids('SD', 'campaign'), opts)) {
    put({ adType: 'SD', entity: 'campaign', id: String(x.campaignId), campaignId: String(x.campaignId), adGroupId: null, name: String(x.name ?? x.campaignId), state: up(x.state), bid: null, budget: num(x.budget) });
  }
  for (const x of await getList(c, '/sd/adGroups', 'adGroupIdFilter', ids('SD', 'adGroup'), opts)) {
    put({ adType: 'SD', entity: 'adGroup', id: String(x.adGroupId), campaignId: String(x.campaignId), adGroupId: String(x.adGroupId), name: String(x.name ?? x.adGroupId), state: up(x.state), bid: num(x.defaultBid), budget: null });
  }
  for (const t of await getList(c, '/sd/targets', 'targetIdFilter', ids('SD', 'target'), opts)) {
    put({ adType: 'SD', entity: 'target', id: String(t.targetId), campaignId: String(t.campaignId), adGroupId: String(t.adGroupId), name: String(t.targetId), state: up(t.state), bid: num(t.bid), budget: null });
  }
  return out;
}

// ── Writing ───────────────────────────────────────────────────────────────────

export interface WriteResult { ok: boolean; id?: string; error?: string }

/** v3/v4 multi-status: { [field]: { success: [{ index, [idField] }], error: [{ index, errors }] } }. */
function multiStatus(data: unknown, field: string, idField: string, count: number): WriteResult[] {
  const out: WriteResult[] = Array.from({ length: count }, () => ({ ok: false, error: 'Amazon did not answer for this item.' }));
  const body = (data as Record<string, { success?: Record<string, unknown>[]; error?: { index: number; errors?: unknown[] }[] }>)?.[field];
  for (const s of body?.success ?? []) out[Number(s.index)] = { ok: true, id: s[idField] !== undefined ? String(s[idField]) : undefined };
  for (const e of body?.error ?? []) out[Number(e.index)] = { ok: false, error: errorText(e.errors) };
  return out;
}

/** Legacy SB/SD: an array in the same order, [{ code: 'SUCCESS', [idField] } | { code, description }]. */
function legacy(data: unknown, idField: string, count: number): WriteResult[] {
  const arr = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return Array.from({ length: count }, (_, i) => {
    const r = arr[i];
    if (!r) return { ok: false, error: 'Amazon did not answer for this item.' };
    return r.code === 'SUCCESS' ? { ok: true, id: r[idField] !== undefined ? String(r[idField]) : undefined } : { ok: false, error: String(r.description ?? r.details ?? r.code ?? 'Refused by Amazon') };
  });
}

function errorText(errors: unknown): string {
  const first = Array.isArray(errors) ? (errors[0] as Record<string, unknown>) : null;
  if (!first) return 'Refused by Amazon';
  const inner = Object.values(first).find((v) => v && typeof v === 'object') as Record<string, unknown> | undefined;
  return String(inner?.message ?? first.message ?? first.errorType ?? 'Refused by Amazon').slice(0, 200);
}

type Call = { path: string; method: 'PUT' | 'POST' | 'DELETE'; type?: string; body?: unknown; parse: (data: unknown) => WriteResult[] };

/** The Amazon call(s) for a group of items of the same ad type and entity. Exported for tests. */
export function callsFor(items: PlanItem[], op: 'apply' | 'undo'): Call[] {
  if (!items.length) return [];
  const { adType, entity } = items[0];
  const target = (i: PlanItem) => (op === 'apply' ? i.after : i.before);
  const field = items[0].field;
  const n = items.length;
  const lower = (s: unknown) => String(s).toLowerCase();

  if (field !== 'create') {
    // update a bid, budget or state
    const patch = (i: PlanItem) => (field === 'state' ? { state: target(i) } : field === 'bid' ? { bid: target(i) } : {});
    if (adType === 'SP') {
      if (entity === 'keyword') return [{ path: '/sp/keywords', method: 'PUT', type: T.spKeyword, body: { keywords: items.map((i) => ({ keywordId: i.id, ...patch(i) })) }, parse: (d) => multiStatus(d, 'keywords', 'keywordId', n) }];
      if (entity === 'target') return [{ path: '/sp/targets', method: 'PUT', type: T.spTarget, body: { targetingClauses: items.map((i) => ({ targetId: i.id, ...patch(i) })) }, parse: (d) => multiStatus(d, 'targetingClauses', 'targetId', n) }];
      if (entity === 'adGroup') return [{ path: '/sp/adGroups', method: 'PUT', type: T.spAdGroup, body: { adGroups: items.map((i) => ({ adGroupId: i.id, ...patch(i) })) }, parse: (d) => multiStatus(d, 'adGroups', 'adGroupId', n) }];
      if (entity === 'campaign') return [{ path: '/sp/campaigns', method: 'PUT', type: T.spCampaign, body: { campaigns: items.map((i) => ({ campaignId: i.id, ...(field === 'budget' ? { budget: { budget: target(i), budgetType: 'DAILY' } } : patch(i)) })) }, parse: (d) => multiStatus(d, 'campaigns', 'campaignId', n) }];
    }
    if (adType === 'SB') {
      if (entity === 'campaign') return [{ path: '/sb/v4/campaigns', method: 'PUT', type: T.sbCampaign, body: { campaigns: items.map((i) => ({ campaignId: i.id, ...(field === 'budget' ? { budget: target(i) } : patch(i)) })) }, parse: (d) => multiStatus(d, 'campaigns', 'campaignId', n) }];
      if (entity === 'adGroup') return [{ path: '/sb/v4/adGroups', method: 'PUT', type: T.sbAdGroup, body: { adGroups: items.map((i) => ({ adGroupId: i.id, ...patch(i) })) }, parse: (d) => multiStatus(d, 'adGroups', 'adGroupId', n) }];
      if (entity === 'keyword') return [{ path: '/sb/keywords', method: 'PUT', body: items.map((i) => ({ keywordId: Number(i.id), adGroupId: Number(i.adGroupId), campaignId: Number(i.campaignId), ...(field === 'state' ? { state: lower(target(i)) } : { bid: target(i) }) })), parse: (d) => legacy(d, 'keywordId', n) }];
    }
    if (adType === 'SD') {
      const st = (i: PlanItem) => (field === 'state' ? { state: lower(target(i)) } : field === 'bid' ? { bid: target(i) } : { budget: target(i) });
      if (entity === 'campaign') return [{ path: '/sd/campaigns', method: 'PUT', body: items.map((i) => ({ campaignId: Number(i.id), ...st(i) })), parse: (d) => legacy(d, 'campaignId', n) }];
      if (entity === 'adGroup') return [{ path: '/sd/adGroups', method: 'PUT', body: items.map((i) => ({ adGroupId: Number(i.id), ...st(i) })), parse: (d) => legacy(d, 'adGroupId', n) }];
      if (entity === 'target') return [{ path: '/sd/targets', method: 'PUT', body: items.map((i) => ({ targetId: Number(i.id), ...st(i) })), parse: (d) => legacy(d, 'targetId', n) }];
    }
    throw new Error(`Desk cannot change ${adType} ${entity} ${field} yet.`);
  }

  // create (apply) or undo a creation
  if (op === 'undo') {
    const ids = items.map((i) => i.id!).filter(Boolean);
    if (entity === 'keyword') {
      // an added keyword is paused, never removed
      if (adType === 'SP') return [{ path: '/sp/keywords', method: 'PUT', type: T.spKeyword, body: { keywords: items.map((i) => ({ keywordId: i.id, state: 'PAUSED' })) }, parse: (d) => multiStatus(d, 'keywords', 'keywordId', n) }];
      return [{ path: '/sb/keywords', method: 'PUT', body: items.map((i) => ({ keywordId: Number(i.id), adGroupId: Number(i.adGroupId), campaignId: Number(i.campaignId), state: 'paused' })), parse: (d) => legacy(d, 'keywordId', n) }];
    }
    // the one exception to "never delete": a negative Desk added in this change is archived again
    if (adType === 'SP' && entity === 'negativeKeyword') return [{ path: '/sp/negativeKeywords/delete', method: 'POST', type: T.spNegKeyword, body: { negativeKeywordIdFilter: { include: ids } }, parse: (d) => multiStatus(d, 'negativeKeywords', 'negativeKeywordId', n) }];
    if (adType === 'SP' && entity === 'campaignNegativeKeyword') return [{ path: '/sp/campaignNegativeKeywords/delete', method: 'POST', type: T.spCampNegKeyword, body: { campaignNegativeKeywordIdFilter: { include: ids } }, parse: (d) => multiStatus(d, 'campaignNegativeKeywords', 'campaignNegativeKeywordId', n) }];
    if (adType === 'SP' && entity === 'negativeAsin') return [{ path: '/sp/negativeTargets/delete', method: 'POST', type: T.spNegTarget, body: { negativeTargetIdFilter: { include: ids } }, parse: (d) => multiStatus(d, 'negativeTargetingClauses', 'targetId', n) }];
    if (adType === 'SB' && entity === 'negativeKeyword') {
      return items.map((i) => ({ path: `/sb/negativeKeywords/${i.id}`, method: 'DELETE' as const, parse: (d: unknown) => [{ ok: (d as { code?: string })?.code === 'SUCCESS' || !(d as { code?: string })?.code, id: i.id ?? undefined }] }));
    }
    throw new Error(`Desk cannot undo ${adType} ${entity}.`);
  }

  if (adType === 'SP') {
    if (entity === 'keyword') return [{ path: '/sp/keywords', method: 'POST', type: T.spKeyword, body: { keywords: items.map((i) => ({ campaignId: i.campaignId, adGroupId: i.adGroupId, keywordText: i.create!.keywordText, matchType: i.create!.matchType, bid: i.create!.bid, state: 'ENABLED' })) }, parse: (d) => multiStatus(d, 'keywords', 'keywordId', n) }];
    if (entity === 'negativeKeyword') return [{ path: '/sp/negativeKeywords', method: 'POST', type: T.spNegKeyword, body: { negativeKeywords: items.map((i) => ({ campaignId: i.campaignId, adGroupId: i.adGroupId, keywordText: i.create!.keywordText, matchType: i.create!.matchType, state: 'ENABLED' })) }, parse: (d) => multiStatus(d, 'negativeKeywords', 'negativeKeywordId', n) }];
    if (entity === 'campaignNegativeKeyword') return [{ path: '/sp/campaignNegativeKeywords', method: 'POST', type: T.spCampNegKeyword, body: { campaignNegativeKeywords: items.map((i) => ({ campaignId: i.campaignId, keywordText: i.create!.keywordText, matchType: i.create!.matchType, state: 'ENABLED' })) }, parse: (d) => multiStatus(d, 'campaignNegativeKeywords', 'campaignNegativeKeywordId', n) }];
    if (entity === 'negativeAsin') return [{ path: '/sp/negativeTargets', method: 'POST', type: T.spNegTarget, body: { negativeTargetingClauses: items.map((i) => ({ campaignId: i.campaignId, adGroupId: i.adGroupId, expression: [{ type: 'ASIN_SAME_AS', value: i.create!.asin }], state: 'ENABLED' })) }, parse: (d) => multiStatus(d, 'negativeTargetingClauses', 'targetId', n) }];
  }
  if (adType === 'SB') {
    if (entity === 'keyword') return [{ path: '/sb/keywords', method: 'POST', body: items.map((i) => ({ campaignId: Number(i.campaignId), adGroupId: Number(i.adGroupId), keywordText: i.create!.keywordText, matchType: lower(i.create!.matchType), bid: i.create!.bid })), parse: (d) => legacy(d, 'keywordId', n) }];
    if (entity === 'negativeKeyword') return [{ path: '/sb/negativeKeywords', method: 'POST', body: items.map((i) => ({ campaignId: Number(i.campaignId), adGroupId: Number(i.adGroupId), keywordText: i.create!.keywordText, matchType: i.create!.matchType === 'NEGATIVE_PHRASE' ? 'negativePhrase' : 'negativeExact' })), parse: (d) => legacy(d, 'keywordId', n) }];
  }
  throw new Error(`Desk cannot create ${adType} ${entity}.`);
}

/** Sends items to Amazon, grouped by ad type and entity; returns one result per item, in order. */
export async function sendItems(a: WriteAccount, items: PlanItem[], op: 'apply' | 'undo', opts?: CallOptions): Promise<{ results: WriteResult[]; denied: boolean }> {
  const c = await ctx(a);
  const results: WriteResult[] = items.map(() => ({ ok: false, error: 'Not sent.' }));
  let denied = false;
  const groups = new Map<string, number[]>();
  items.forEach((i, idx) => { const k = `${i.adType}|${i.entity}|${i.field}`; groups.set(k, [...(groups.get(k) ?? []), idx]); });

  for (const idxs of groups.values()) {
    const group = idxs.map((i) => items[i]);
    let calls: Call[];
    try { calls = callsFor(group, op); } catch (e) { idxs.forEach((i) => { results[i] = { ok: false, error: (e as Error).message }; }); continue; }
    // one call for the whole group, or one call per item (SB negative archive)
    const perItem = calls.length === group.length && calls.length > 1;
    for (let k = 0; k < calls.length; k++) {
      const call = calls[k];
      const slots = perItem ? [idxs[k]] : idxs;
      try {
        const { data } = await adsRequest<unknown>({ ...c, path: call.path, method: call.method, contentType: call.type, accept: call.type, body: call.body }, opts);
        call.parse(data).forEach((r, j) => { results[slots[j]] = r; });
      } catch (e) {
        const err = e as AmazonApiError;
        if (err instanceof AmazonApiError && err.isAuthError) denied = true;
        slots.forEach((i) => { results[i] = { ok: false, error: err.message.slice(0, 200) }; });
      }
    }
  }
  return { results, denied };
}
