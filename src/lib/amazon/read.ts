import type { NextRequest } from 'next/server';
import type { AmazonAdAccount } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { AuthenticatedUser } from '@/lib/requireAuth';
import { accountWhere, amazonScopeOf } from './access';
import type { StoredRow } from './aggregate';
import { dataDayOf } from './reportJobs';
import { addDays, weekStart } from './rows';
import { DEFAULT_TARGET_ACOS } from './playbook';

// Shared by the Amazon read endpoints: which accounts the caller may read, over which days, and the stored rows.

export type ReadableAccount = AmazonAdAccount & { client: { name: string } | null };

export class ReadError extends Error { constructor(message: string, public status: number) { super(message); } }

/** Admins read every tracked account; everyone else only tracked accounts linked to a client they may see. */
export async function readableAccounts(user: Pick<AuthenticatedUser, 'id' | 'role' | 'department'>, filter: { accountId?: string | null; clientId?: string | null }): Promise<ReadableAccount[]> {
  const scope = await amazonScopeOf(user);
  const base = user.role === 'ADMIN' ? { isEnabled: true } : accountWhere(scope);
  const accounts = await prisma.amazonAdAccount.findMany({
    where: { ...base, ...(filter.accountId ? { id: filter.accountId } : {}), ...(filter.clientId ? { clientId: filter.clientId } : {}) },
    include: { client: { select: { name: true } } }, orderBy: { name: 'asc' },
  });
  if (filter.accountId && !accounts.length) throw new ReadError('No tracked Amazon account with that id that you may see. Use list_amazon_accounts.', 404);
  return accounts;
}

export async function oneAccount(user: Pick<AuthenticatedUser, 'id' | 'role' | 'department'>, accountId: string | null): Promise<ReadableAccount> {
  if (!accountId) throw new ReadError('accountId is required (from list_amazon_accounts).', 400);
  return (await readableAccounts(user, { accountId }))[0];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** ?from&to, defaulting to the 30 days ending on the account's last full day. At most 120 days. */
export function rangeFor(req: NextRequest, account: Pick<AmazonAdAccount, 'timezone'>): { from: string; to: string } {
  const sp = req.nextUrl.searchParams;
  const to = sp.get('to') ?? dataDayOf(account);
  const from = sp.get('from') ?? addDays(to, -29);
  if (!DAY.test(from) || !DAY.test(to)) throw new ReadError('from and to must be yyyy-MM-dd', 400);
  if (from > to) throw new ReadError('from must be on or before to', 400);
  if (from < addDays(to, -399)) throw new ReadError('The range can be at most 400 days', 400);
  return { from, to };
}

/** The previous period of the same length, for comparisons. */
export function previousRange(r: { from: string; to: string }): { from: string; to: string } {
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
  return { from: addDays(r.from, -days), to: addDays(r.from, -1) };
}

/**
 * Stored rows of one level. Days older than ~60 are kept as weekly totals (dated their Monday): a week that starts
 * before `from` but ends inside the range is counted whole, so very old ranges are rounded out to whole weeks.
 */
export async function loadRows(accountIds: string[], level: string, r: { from: string; to: string }, adType?: string | null): Promise<StoredRow[]> {
  const rows = await prisma.amazonAdsDaily.findMany({
    where: {
      accountId: { in: accountIds }, level, ...(adType ? { adType } : {}),
      OR: [
        { period: 'D', date: { gte: r.from, lte: r.to } },
        { period: 'W', date: { gte: weekStart(r.from), lte: r.to } },
      ],
    },
  });
  return rows as unknown as StoredRow[];
}

export function targetAcosOf(a: Pick<AmazonAdAccount, 'targetAcos'>): { targetAcos: number; targetAcosSet: boolean } {
  return a.targetAcos ? { targetAcos: a.targetAcos, targetAcosSet: true } : { targetAcos: DEFAULT_TARGET_ACOS, targetAcosSet: false };
}

export const accountHeader = (a: ReadableAccount) => ({
  accountId: a.id, name: a.name, countryCode: a.countryCode, currency: a.currency, clientId: a.clientId,
  clientName: a.client?.name ?? null, brand: a.brand, canWrite: a.canWrite, ...targetAcosOf(a),
  lastSyncedAt: a.lastSyncedAt, syncedFrom: a.syncedFrom,
});
