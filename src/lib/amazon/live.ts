import { adsRequest, type CallOptions } from './api';
import { getAccessToken } from './connection';

// Live reads from Amazon (current bids, states and budgets), for the read tools. Each ad type is read on its own and a
// failure becomes a warning, so one unsupported endpoint never hides the rest. Nothing here changes an account.

export interface LiveAccount { profileId: string; apiHost: string; connectionId: string }

export interface LiveTarget {
  adType: 'SP' | 'SB' | 'SD'; kind: 'keyword' | 'target';
  id: string; campaignId: string; adGroupId: string;
  text: string; matchType: string | null; state: string; bid: number | null; bidIsDefault: boolean;
}

export interface LiveCampaign {
  adType: 'SP' | 'SB' | 'SD'; campaignId: string; name: string; state: string;
  budget: number | null; budgetType: string | null; usagePercent: number | null;
}

const SP = {
  campaign: 'application/vnd.spCampaign.v3+json',
  adGroup: 'application/vnd.spAdGroup.v3+json',
  keyword: 'application/vnd.spKeyword.v3+json',
  target: 'application/vnd.spTargetingClause.v3+json',
  usage: 'application/vnd.spcampaignbudgetusage.v1+json',
};
const SB_CAMPAIGN = 'application/vnd.sbcampaignresource.v4+json';
const SB_USAGE = 'application/vnd.sbcampaignbudgetusage.v1+json';
const SD_USAGE = 'application/vnd.sdcampaignbudgetusage.v1+json';
const MAX_ITEMS = 5000;

const lower = (s: unknown) => String(s ?? '').toUpperCase();
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

async function ctx(a: LiveAccount) {
  const t = await getAccessToken(a.connectionId);
  return { host: a.apiHost, accessToken: t.accessToken, clientId: t.clientId, profileId: a.profileId };
}
type Ctx = Awaited<ReturnType<typeof ctx>>;

/** POST .../list with nextToken paging, up to MAX_ITEMS. */
async function listAll<T>(c: Ctx, path: string, type: string, field: string, body: Record<string, unknown>, opts?: CallOptions): Promise<T[]> {
  const out: T[] = [];
  let nextToken: string | undefined;
  do {
    const { data } = await adsRequest<Record<string, unknown>>({ ...c, path, method: 'POST', contentType: type, accept: type, body: { ...body, maxResults: 1000, ...(nextToken ? { nextToken } : {}) } }, opts);
    out.push(...((data?.[field] as T[]) ?? []));
    nextToken = (data?.nextToken as string | undefined) || undefined;
  } while (nextToken && out.length < MAX_ITEMS);
  return out;
}

const live = { include: ['ENABLED', 'PAUSED'] };
const idFilter = (ids?: string[]) => (ids?.length ? { include: ids } : undefined);

function describeExpression(expr: unknown): string {
  if (!Array.isArray(expr)) return '';
  return expr.map((e) => { const x = e as { type?: string; value?: unknown }; return x.value !== undefined ? `${x.type ?? ''}=${typeof x.value === 'object' ? JSON.stringify(x.value) : x.value}` : String(x.type ?? ''); }).join(' ');
}

export async function liveTargets(a: LiveAccount, filter: { campaignIds?: string[] } = {}, opts?: CallOptions): Promise<{ targets: LiveTarget[]; warnings: string[] }> {
  const c = await ctx(a);
  const warnings: string[] = [];
  const targets: LiveTarget[] = [];
  const campaignIdFilter = idFilter(filter.campaignIds);

  // SP: ad group default bids fill in keywords/targets that have no bid of their own
  const defaults = new Map<string, number>();
  try {
    const groups = await listAll<{ adGroupId: string; defaultBid?: number }>(c, '/sp/adGroups/list', SP.adGroup, 'adGroups', { stateFilter: live, ...(campaignIdFilter ? { campaignIdFilter } : {}) }, opts);
    for (const g of groups) if (g.defaultBid !== undefined) defaults.set(String(g.adGroupId), g.defaultBid);
  } catch (e) { warnings.push(`SP ad group default bids: ${(e as Error).message}`); }
  const spBid = (bid: unknown, adGroupId: string) => {
    const own = numOrNull(bid);
    return own !== null ? { bid: own, bidIsDefault: false } : { bid: defaults.get(adGroupId) ?? null, bidIsDefault: true };
  };

  try {
    const kws = await listAll<Record<string, unknown>>(c, '/sp/keywords/list', SP.keyword, 'keywords', { stateFilter: live, ...(campaignIdFilter ? { campaignIdFilter } : {}) }, opts);
    for (const k of kws) targets.push({ adType: 'SP', kind: 'keyword', id: String(k.keywordId), campaignId: String(k.campaignId), adGroupId: String(k.adGroupId), text: String(k.keywordText ?? ''), matchType: lower(k.matchType) || null, state: lower(k.state), ...spBid(k.bid, String(k.adGroupId)) });
  } catch (e) { warnings.push(`SP keywords: ${(e as Error).message}`); }

  try {
    const tgs = await listAll<Record<string, unknown>>(c, '/sp/targets/list', SP.target, 'targetingClauses', { stateFilter: live, ...(campaignIdFilter ? { campaignIdFilter } : {}) }, opts);
    for (const t of tgs) targets.push({ adType: 'SP', kind: 'target', id: String(t.targetId), campaignId: String(t.campaignId), adGroupId: String(t.adGroupId), text: describeExpression(t.resolvedExpression ?? t.expression), matchType: lower(t.expressionType) || null, state: lower(t.state), ...spBid(t.bid, String(t.adGroupId)) });
  } catch (e) { warnings.push(`SP product targets: ${(e as Error).message}`); }

  try {
    const q = new URLSearchParams({ stateFilter: 'enabled,paused', count: '5000' });
    if (filter.campaignIds?.length) q.set('campaignIdFilter', filter.campaignIds.join(','));
    const { data } = await adsRequest<Record<string, unknown>[]>({ ...c, path: `/sb/keywords?${q}` }, opts);
    for (const k of data ?? []) targets.push({ adType: 'SB', kind: 'keyword', id: String(k.keywordId), campaignId: String(k.campaignId), adGroupId: String(k.adGroupId), text: String(k.keywordText ?? ''), matchType: lower(k.matchType) || null, state: lower(k.state), bid: numOrNull(k.bid), bidIsDefault: false });
  } catch (e) { warnings.push(`SB keywords: ${(e as Error).message}`); }

  try {
    const q = new URLSearchParams({ stateFilter: 'enabled,paused', count: '5000' });
    if (filter.campaignIds?.length) q.set('campaignIdFilter', filter.campaignIds.join(','));
    const { data } = await adsRequest<Record<string, unknown>[]>({ ...c, path: `/sd/targets?${q}` }, opts);
    for (const t of data ?? []) targets.push({ adType: 'SD', kind: 'target', id: String(t.targetId), campaignId: String(t.campaignId), adGroupId: String(t.adGroupId), text: describeExpression(t.resolvedExpression ?? t.expression), matchType: null, state: lower(t.state), bid: numOrNull(t.bid), bidIsDefault: false });
  } catch (e) { warnings.push(`SD targets: ${(e as Error).message}`); }

  return { targets, warnings };
}

async function usage(c: Ctx, path: string, type: string, ids: string[], opts?: CallOptions): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await adsRequest<{ success?: { campaignId: string | number; budgetUsagePercent?: number }[] }>(
      { ...c, path, method: 'POST', contentType: type, accept: type, body: { campaignIds: ids.slice(i, i + 100) } }, opts);
    for (const s of data?.success ?? []) if (s.budgetUsagePercent !== undefined) out.set(String(s.campaignId), s.budgetUsagePercent);
  }
  return out;
}

export async function liveCampaigns(a: LiveAccount, opts?: CallOptions): Promise<{ campaigns: LiveCampaign[]; warnings: string[] }> {
  const c = await ctx(a);
  const warnings: string[] = [];
  const campaigns: LiveCampaign[] = [];

  try {
    const sp = await listAll<Record<string, unknown>>(c, '/sp/campaigns/list', SP.campaign, 'campaigns', { stateFilter: live }, opts);
    const list = sp.map((x) => ({ adType: 'SP' as const, campaignId: String(x.campaignId), name: String(x.name ?? ''), state: lower(x.state), budget: numOrNull((x.budget as { budget?: unknown })?.budget), budgetType: ((x.budget as { budgetType?: string })?.budgetType) ?? null, usagePercent: null as number | null }));
    try {
      const u = await usage(c, '/sp/campaigns/budget/usage', SP.usage, list.filter((x) => x.state === 'ENABLED').map((x) => x.campaignId), opts);
      list.forEach((x) => { x.usagePercent = u.get(x.campaignId) ?? null; });
    } catch (e) { warnings.push(`SP budget usage: ${(e as Error).message}`); }
    campaigns.push(...list);
  } catch (e) { warnings.push(`SP campaigns: ${(e as Error).message}`); }

  try {
    const sb = await listAll<Record<string, unknown>>(c, '/sb/v4/campaigns/list', SB_CAMPAIGN, 'campaigns', { stateFilter: live }, opts);
    const list = sb.map((x) => ({ adType: 'SB' as const, campaignId: String(x.campaignId), name: String(x.name ?? ''), state: lower(x.state), budget: numOrNull(x.budget), budgetType: (x.budgetType as string) ?? null, usagePercent: null as number | null }));
    try {
      const u = await usage(c, '/sb/campaigns/budget/usage', SB_USAGE, list.filter((x) => x.state === 'ENABLED').map((x) => x.campaignId), opts);
      list.forEach((x) => { x.usagePercent = u.get(x.campaignId) ?? null; });
    } catch (e) { warnings.push(`SB budget usage: ${(e as Error).message}`); }
    campaigns.push(...list);
  } catch (e) { warnings.push(`SB campaigns: ${(e as Error).message}`); }

  try {
    const { data } = await adsRequest<Record<string, unknown>[]>({ ...c, path: '/sd/campaigns?stateFilter=enabled,paused' }, opts);
    const list = (data ?? []).map((x) => ({ adType: 'SD' as const, campaignId: String(x.campaignId), name: String(x.name ?? ''), state: lower(x.state), budget: numOrNull(x.budget), budgetType: (x.budgetType as string) ?? null, usagePercent: null as number | null }));
    try {
      const u = await usage(c, '/sd/campaigns/budget/usage', SD_USAGE, list.filter((x) => x.state === 'ENABLED').map((x) => x.campaignId), opts);
      list.forEach((x) => { x.usagePercent = u.get(x.campaignId) ?? null; });
    } catch (e) { warnings.push(`SD budget usage: ${(e as Error).message}`); }
    campaigns.push(...list);
  } catch (e) { warnings.push(`SD campaigns: ${(e as Error).message}`); }

  return { campaigns, warnings };
}
