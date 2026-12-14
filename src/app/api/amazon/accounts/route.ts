import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { accountWhere, amazonScopeOf } from '@/lib/amazon/access';
import { connectionSummary } from '@/lib/amazon/connection';

// ── GET - the Amazon ad accounts the caller may see ───────────────────────────
// Admins: every account Amazon has shown us, linked or not. Everyone else: only accounts an admin switched on and
// linked to a client they may see (their own clients as KAM; Operations see all).

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  try {
    const isAdmin = user.role === 'ADMIN';
    const scope = await amazonScopeOf(user);
    const [data, connection, waiting] = await Promise.all([
      prisma.amazonAdAccount.findMany({
        where: accountWhere(scope, { includeAll: isAdmin }),
        include: { client: { select: { id: true, name: true } } },
        orderBy: [{ isEnabled: 'desc' }, { name: 'asc' }],
      }),
      connectionSummary(),
      prisma.amazonReportJob.groupBy({ by: ['accountId'], where: { status: { in: ['QUEUED', 'PENDING'] } }, _count: { _all: true } }),
    ]);
    const waitingBy = new Map(waiting.map((w) => [w.accountId, w._count._all]));
    return NextResponse.json({
      connection: { connected: connection.connected, state: connection.state, daysLeft: connection.daysLeft, expiresAt: connection.expiresAt },
      data: data.map((a) => ({
        id: a.id, profileId: a.profileId, name: a.name, countryCode: a.countryCode, currency: a.currency, timezone: a.timezone,
        accountType: a.accountType, region: a.region, isEnabled: a.isEnabled,
        clientId: a.clientId, clientName: a.client?.name ?? null, brand: a.brand,
        canWrite: a.canWrite, writeCheckedAt: a.writeCheckedAt, targetAcos: a.targetAcos, changesEnabled: a.changesEnabled,
        lastSeenAt: a.lastSeenAt, lastSyncedAt: a.lastSyncedAt, lastSyncError: a.lastSyncError, syncedFrom: a.syncedFrom, reportsWaiting: waitingBy.get(a.id) ?? 0,
      })),
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
