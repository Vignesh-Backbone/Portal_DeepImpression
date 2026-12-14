import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';
import { AmazonApiError } from './api';
import { consentDaysLeft, consentExpiresAt, consentState, lwaCredentials, refreshAccessToken } from './lwa';
import { isRegion, type Region } from './regions';

// Backbone's Amazon Ads login. One row, id "default" (a brand's own connection, later, gets its own row). The refresh
// token and the cached access token are encrypted with the same AES-256-GCM helper as Meta, and never leave the server.

export const DEFAULT_CONNECTION = 'default';

export interface SaveInput {
  region: Region; refreshToken: string; accessToken: string; accessExpiresAt: Date; scopes: string[];
  lwaUserId: string | null; lwaUserName: string | null; connectedById: string;
}

export async function saveConnection(input: SaveInput, id = DEFAULT_CONNECTION): Promise<void> {
  const data = {
    region: input.region,
    refreshTokenEncrypted: encryptToken(input.refreshToken),
    accessTokenEncrypted: encryptToken(input.accessToken),
    accessExpiresAt: input.accessExpiresAt,
    scopes: input.scopes,
    consentAt: new Date(),
    lwaUserId: input.lwaUserId, lwaUserName: input.lwaUserName,
    connectedById: input.connectedById, lastError: null,
  };
  await prisma.amazonConnection.upsert({ where: { id }, create: { id, ...data }, update: data });
}

export async function disconnect(id = DEFAULT_CONNECTION): Promise<boolean> {
  return (await prisma.amazonConnection.deleteMany({ where: { id } })).count > 0;
}

/**
 * A valid access token for API calls: the cached one while it has 2+ minutes left, else a fresh one from the refresh
 * token (cached again). Throws a clear AmazonApiError when not connected or the consent has run out.
 */
export async function getAccessToken(id = DEFAULT_CONNECTION, now = new Date(), fetchImpl: typeof fetch = fetch): Promise<{ accessToken: string; clientId: string }> {
  const app = lwaCredentials();
  if (!app) throw new AmazonApiError('AMAZON_ADS_CLIENT_ID / AMAZON_ADS_CLIENT_SECRET are not set in Vercel.', 0, 'NOT_CONFIGURED');
  const conn = await prisma.amazonConnection.findUnique({ where: { id } });
  if (!conn) throw new AmazonApiError('Amazon Ads is not connected yet. An admin opens Amazon Ads → Accounts and clicks Connect Amazon Ads.', 0, 'NOT_CONNECTED');
  if (consentState(conn.consentAt, now) === 'expired') throw new AmazonApiError('The Amazon Ads login is over a year old and has expired. An admin must click Connect Amazon Ads again.', 0, 'EXPIRED');

  if (conn.accessTokenEncrypted && conn.accessExpiresAt && conn.accessExpiresAt.getTime() - now.getTime() > 2 * 60 * 1000) {
    try { return { accessToken: decryptToken(conn.accessTokenEncrypted), clientId: app.clientId }; } catch { /* refresh below */ }
  }
  const region: Region = isRegion(conn.region) ? conn.region : 'EU';
  try {
    const t = await refreshAccessToken(app, region, decryptToken(conn.refreshTokenEncrypted), fetchImpl, now);
    await prisma.amazonConnection.update({
      where: { id },
      data: {
        accessTokenEncrypted: encryptToken(t.accessToken), accessExpiresAt: t.expiresAt, lastError: null,
        // Amazon may rotate the refresh token; keep the newest one.
        ...(t.refreshToken ? { refreshTokenEncrypted: encryptToken(t.refreshToken) } : {}),
      },
    });
    return { accessToken: t.accessToken, clientId: app.clientId };
  } catch (e) {
    await prisma.amazonConnection.update({ where: { id }, data: { lastError: (e as Error).message.slice(0, 300) } }).catch(() => {});
    throw e;
  }
}

export interface ConnectionSummary {
  connected: boolean;
  region: Region | null;
  name: string | null;
  lwaUserId: string | null;
  consentAt: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  state: 'ok' | 'warn' | 'expired' | null; // warn = inside the last 30 days: reconnect
  scopes: string[];
  lastError: string | null;
}

export async function connectionSummary(id = DEFAULT_CONNECTION, now = new Date()): Promise<ConnectionSummary> {
  const conn = await prisma.amazonConnection.findUnique({ where: { id } });
  if (!conn) return { connected: false, region: null, name: null, lwaUserId: null, consentAt: null, expiresAt: null, daysLeft: null, state: null, scopes: [], lastError: null };
  const state = consentState(conn.consentAt, now);
  return {
    connected: state !== 'expired',
    region: isRegion(conn.region) ? conn.region : null,
    name: conn.lwaUserName, lwaUserId: conn.lwaUserId,
    consentAt: conn.consentAt.toISOString(),
    expiresAt: consentExpiresAt(conn.consentAt).toISOString(),
    daysLeft: consentDaysLeft(conn.consentAt, now),
    state, scopes: conn.scopes, lastError: conn.lastError,
  };
}
