import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';
import { AmazonApiError } from '../api';
import { isSpKind, marketplaceFor, SP_ENDPOINTS, spCredentials, type SpKind } from './config';
import { authDaysLeft, authState, refreshSpToken } from './oauth';

// One row per seller or vendor account a brand has authorised (Amazon's id + country). Tokens are encrypted with the same
// AES-256-GCM helper as Meta and Amazon Ads and never leave the server.

export interface SaveSellerInput {
  sellingPartnerId: string; country: string; kind: SpKind; clientId: string | null; invitedById: string | null;
  refreshToken: string; accessToken: string; accessExpiresAt: Date;
}

export async function saveSellerConnection(input: SaveSellerInput, now = new Date()): Promise<{ id: string; isNew: boolean }> {
  const m = marketplaceFor(input.country);
  if (!m) throw new AmazonApiError(`Unknown Amazon store "${input.country}".`, 0);
  const tokens = {
    region: m.region, marketplaceId: m.marketplaceId, accountType: input.kind,
    refreshTokenEncrypted: encryptToken(input.refreshToken),
    accessTokenEncrypted: encryptToken(input.accessToken),
    accessExpiresAt: input.accessExpiresAt,
    consentAt: now, lastError: null,
  };
  const where = { sellingPartnerId_country: { sellingPartnerId: input.sellingPartnerId, country: m.country } };
  const existing = await prisma.amazonSellerConnection.findUnique({ where, select: { id: true } });
  const row = await prisma.amazonSellerConnection.upsert({
    where,
    create: { sellingPartnerId: input.sellingPartnerId, country: m.country, clientId: input.clientId, invitedById: input.invitedById, ...tokens },
    // A fresh consent never unlinks a seller: the client only changes when the new link names one.
    update: { ...tokens, ...(input.clientId ? { clientId: input.clientId } : {}), ...(input.invitedById ? { invitedById: input.invitedById } : {}) },
    select: { id: true },
  });
  return { id: row.id, isNew: !existing };
}

/** A valid access token and the API host for one seller. Refreshes (and caches) when under 2 minutes are left. */
export async function getSellerAccessToken(id: string, now = new Date(), fetchImpl: typeof fetch = fetch): Promise<{ accessToken: string; endpoint: string; marketplaceId: string; sellingPartnerId: string; kind: SpKind }> {
  const app = spCredentials();
  if (!app) throw new AmazonApiError('The Amazon seller app keys are not set in Vercel.', 0, 'NOT_CONFIGURED');
  const conn = await prisma.amazonSellerConnection.findUnique({ where: { id } });
  if (!conn) throw new AmazonApiError('This seller account is not connected.', 0, 'NOT_CONNECTED');
  const out = (accessToken: string) => ({ accessToken, endpoint: SP_ENDPOINTS[conn.region as keyof typeof SP_ENDPOINTS] ?? SP_ENDPOINTS.EU, marketplaceId: conn.marketplaceId, sellingPartnerId: conn.sellingPartnerId, kind: (isSpKind(conn.accountType) ? conn.accountType : 'seller') as SpKind });

  if (conn.accessTokenEncrypted && conn.accessExpiresAt && conn.accessExpiresAt.getTime() - now.getTime() > 2 * 60 * 1000) {
    try { return out(decryptToken(conn.accessTokenEncrypted)); } catch { /* refresh below */ }
  }
  try {
    const t = await refreshSpToken(app, decryptToken(conn.refreshTokenEncrypted), fetchImpl, now);
    await prisma.amazonSellerConnection.update({
      where: { id },
      data: {
        accessTokenEncrypted: encryptToken(t.accessToken), accessExpiresAt: t.expiresAt, lastError: null,
        ...(t.refreshToken ? { refreshTokenEncrypted: encryptToken(t.refreshToken) } : {}),
      },
    });
    return out(t.accessToken);
  } catch (e) {
    await prisma.amazonSellerConnection.update({ where: { id }, data: { lastError: (e as Error).message.slice(0, 300) } }).catch(() => {});
    throw e;
  }
}

export interface SellerConnectionRow {
  id: string; sellingPartnerId: string; country: string; kind: SpKind; clientId: string | null; clientName: string | null;
  consentAt: string; daysLeft: number; state: 'ok' | 'warn' | 'expired'; lastCheckedAt: string | null; lastError: string | null;
  /** Daily data pulls: when rows last arrived, the last problem, and how many reports are still to come or failed. */
  data: { syncedAt: string | null; error: string | null; started: boolean; waiting: number; failed: number; lastFailure: string | null };
}

/** What the admin screen shows. Never includes a token. */
export async function listSellerConnections(now = new Date()): Promise<SellerConnectionRow[]> {
  const rows = await prisma.amazonSellerConnection.findMany({ include: { client: { select: { name: true } } }, orderBy: { createdAt: 'desc' } });
  const { pullStatus } = await import('./pull/jobs');
  const pulls = await pullStatus(now).catch(() => new Map<string, { waiting: number; failed: number; lastFailure: string | null }>());
  return rows.map((r) => ({
    id: r.id, sellingPartnerId: r.sellingPartnerId, country: r.country, kind: isSpKind(r.accountType) ? r.accountType : 'seller', clientId: r.clientId, clientName: r.client?.name ?? null,
    consentAt: r.consentAt.toISOString(), daysLeft: authDaysLeft(r.consentAt, now), state: authState(r.consentAt, now),
    lastCheckedAt: r.lastCheckedAt?.toISOString() ?? null, lastError: r.lastError,
    data: {
      syncedAt: r.dataSyncedAt?.toISOString() ?? null, error: r.dataError, started: !!r.dataBackfilledAt,
      waiting: pulls.get(r.id)?.waiting ?? 0, failed: pulls.get(r.id)?.failed ?? 0, lastFailure: pulls.get(r.id)?.lastFailure ?? null,
    },
  }));
}

/**
 * Proof that the connection works: asks Amazon which stores this seller takes part in (Sellers API, needs no special
 * role). Saves the result on the row so the screen can show "working" or the reason it is not.
 */
export async function checkSellerConnection(id: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; stores: string[]; error: string | null }> {
  try {
    const t = await getSellerAccessToken(id, new Date(), fetchImpl);
    if (t.kind === 'vendor') {
      // Vendors have no "which stores" call: a fresh access token from Amazon is the proof that the authorisation holds.
      await prisma.amazonSellerConnection.update({ where: { id }, data: { lastCheckedAt: new Date(), lastError: null } });
      return { ok: true, stores: [], error: null };
    }
    const res = await fetchImpl(`${t.endpoint}/sellers/v1/marketplaceParticipations`, {
      headers: { 'x-amz-access-token': t.accessToken, 'user-agent': 'BackboneDesk/1.0 (Language=TypeScript)', accept: 'application/json' },
    });
    const json = await res.json().catch(() => ({})) as { payload?: { marketplace?: { name?: string; countryCode?: string } }[]; errors?: { message?: string }[] };
    if (!res.ok) {
      const why = res.status === 403
        ? 'Amazon refused (403). A new authorisation can take up to an hour to start working; try again later.'
        : json.errors?.[0]?.message || `Amazon answered ${res.status}.`;
      throw new AmazonApiError(why, res.status);
    }
    const stores = (json.payload ?? []).map((p) => p.marketplace?.countryCode || p.marketplace?.name || '').filter(Boolean);
    await prisma.amazonSellerConnection.update({ where: { id }, data: { lastCheckedAt: new Date(), lastError: null } });
    return { ok: true, stores, error: null };
  } catch (e) {
    const error = (e as Error).message.slice(0, 300);
    await prisma.amazonSellerConnection.update({ where: { id }, data: { lastCheckedAt: new Date(), lastError: error } }).catch(() => {});
    return { ok: false, stores: [], error };
  }
}
