import { prisma } from '@/lib/prisma';
import { adsRequest, AmazonApiError, listProfiles, type AmazonProfile, type CallOptions } from './api';
import { getAccessToken, DEFAULT_CONNECTION } from './connection';
import { REGION_LIST, type Region } from './regions';

// Finding ad accounts (profiles) on all three API hosts, and checking whether Desk may change each one.

export interface ProfileFields {
  profileId: string; name: string; countryCode: string; currency: string; timezone: string;
  accountType: string; accountInfoId: string | null; marketplaceId: string | null; region: Region; apiHost: string;
}

export function profileToFields(p: AmazonProfile, region: Region, apiHost: string): ProfileFields {
  const info = p.accountInfo ?? {};
  const countryCode = (p.countryCode || '').toUpperCase();
  return {
    profileId: String(p.profileId),
    name: info.name?.trim() || `${countryCode} ${p.profileId}`,
    countryCode,
    currency: p.currencyCode || 'USD',
    timezone: p.timezone || 'UTC',
    accountType: (info.type || 'seller').toLowerCase(),
    accountInfoId: info.id ?? null,
    marketplaceId: info.marketplaceStringId ?? null,
    region, apiHost,
  };
}

export interface DiscoverResult { found: number; added: number; updated: number; hosts: { region: Region; count: number; error?: string }[] }

/** Asks each API host which profiles this login can see. New ones arrive switched off and unlinked; admin choices stay. */
export async function discoverAccounts(connectionId = DEFAULT_CONNECTION, opts?: CallOptions): Promise<DiscoverResult> {
  const { accessToken, clientId } = await getAccessToken(connectionId);
  const hosts: DiscoverResult['hosts'] = [];
  const rows: ProfileFields[] = [];
  for (const r of REGION_LIST) {
    try {
      const profiles = await listProfiles(r.apiHost, accessToken, clientId, opts);
      rows.push(...profiles.map((p) => profileToFields(p, r.region, r.apiHost)));
      hosts.push({ region: r.region, count: profiles.length });
    } catch (e) {
      hosts.push({ region: r.region, count: 0, error: (e as Error).message });
    }
  }
  if (hosts.every((h) => h.error)) throw new AmazonApiError(`No API host answered: ${hosts.map((h) => `${h.region}: ${h.error}`).join(' · ')}`, 0);

  let added = 0, updated = 0;
  const now = new Date();
  for (const f of rows) {
    const existing = await prisma.amazonAdAccount.findUnique({ where: { profileId: f.profileId }, select: { id: true } });
    if (existing) {
      await prisma.amazonAdAccount.update({ where: { id: existing.id }, data: { ...f, connectionId, lastSeenAt: now } });
      updated++;
    } else {
      await prisma.amazonAdAccount.create({ data: { ...f, connectionId, lastSeenAt: now, isEnabled: false } });
      added++;
    }
  }
  return { found: rows.length, added, updated, hosts };
}

/** Takes untracked accounts off Desk's list (or brings them back). All or nothing: a tracked or unknown id stops it. */
export async function setAccountsHidden(ids: string[], hidden: boolean) {
  const unique = [...new Set(ids)];
  const found = await prisma.amazonAdAccount.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, countryCode: true, isEnabled: true } });
  if (found.length !== unique.length) return { changed: [], error: 'Some of these accounts were not found.' };
  const tracked = hidden ? found.filter((a) => a.isEnabled) : [];
  if (tracked.length) return { changed: [], error: `Switch tracking off first: ${tracked.map((a) => `${a.name} ${a.countryCode}`).join(', ')} is tracked.` };
  await prisma.amazonAdAccount.updateMany({ where: hidden ? { id: { in: unique }, isEnabled: false } : { id: { in: unique } }, data: { hiddenAt: hidden ? new Date() : null } });
  return { changed: found.map(({ id, name, countryCode }) => ({ id, name, countryCode })), error: undefined };
}

const SP_CAMPAIGN = 'application/vnd.spCampaign.v3+json';

export interface WriteCheck { canWrite: boolean | null; note: string }

/**
 * Can Desk change this account? Amazon has no read-only way to ask, so this re-saves one Sponsored Products campaign
 * with the state it already has (nothing changes). 401/403 means Viewer access through the Manager Account.
 * Runs only when an admin presses "Check" (and the change tools record any 401 they meet later).
 */
export async function checkWriteAccess(account: { id: string; profileId: string; apiHost: string; connectionId: string }, opts?: CallOptions): Promise<WriteCheck> {
  const { accessToken, clientId } = await getAccessToken(account.connectionId);
  const base = { host: account.apiHost, accessToken, clientId, profileId: account.profileId };
  let result: WriteCheck;
  try {
    const list = await adsRequest<{ campaigns?: { campaignId: string; state: string }[] }>({
      ...base, path: '/sp/campaigns/list', method: 'POST', contentType: SP_CAMPAIGN,
      body: { maxResults: 1, stateFilter: { include: ['ENABLED', 'PAUSED'] } },
    }, opts);
    const c = list.data?.campaigns?.[0];
    if (!c) {
      result = { canWrite: null, note: 'No active or paused Sponsored Products campaign to test with.' };
    } else {
      const put = await adsRequest<{ campaigns?: { success?: unknown[]; error?: { errors?: { errorType?: string; errorValue?: unknown }[] }[] } }>({
        ...base, path: '/sp/campaigns', method: 'PUT', contentType: SP_CAMPAIGN,
        body: { campaigns: [{ campaignId: c.campaignId, state: c.state }] },
      }, opts);
      const ok = (put.data?.campaigns?.success?.length ?? 0) > 0;
      result = ok
        ? { canWrite: true, note: 'Desk can change this account.' }
        : { canWrite: null, note: `Amazon did not accept the test: ${JSON.stringify(put.data?.campaigns?.error ?? put.data).slice(0, 200)}` };
    }
  } catch (e) {
    if (e instanceof AmazonApiError && e.isAuthError) result = { canWrite: false, note: 'Read-only: this account is linked to the Manager Account with Viewer access.' };
    else throw e;
  }
  await prisma.amazonAdAccount.update({ where: { id: account.id }, data: { canWrite: result.canWrite, writeCheckedAt: new Date() } });
  return result;
}
