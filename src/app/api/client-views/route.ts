import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { dashboardsFor } from '@/lib/clientPortal/dashboards';
import { clientNames } from '@/lib/commandCentreScope';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';

/**
 * The clients this staff member may see as the client sees them: every active client for admins, Arun, Anju and
 * Operations; their own clients for a KAM. With each, the client page and its full dashboards.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const all = seesEveryClient(user);
  const rows = await prisma.client.findMany({
    where: { status: 'ACTIVE', id: { notIn: [...INTERNAL_CLIENT_IDS] }, ...(all ? {} : { accountLeadId: user.id }) },
    select: { id: true, name: true, logoUrl: true, brands: true, accountLead: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  const logins = await prisma.clientUser.groupBy({ by: ['clientId'], where: { clientId: { in: rows.map((c) => c.id) }, isActive: true }, _count: { _all: true } });
  const count = new Map(logins.map((l) => [l.clientId, l._count._all]));
  return NextResponse.json({
    data: {
      all,
      clients: rows.map((c) => ({
        id: c.id, name: c.name, kam: c.accountLead?.name ?? null, logins: count.get(c.id) ?? 0,
        logoUrl: c.logoUrl && (c.logoUrl.startsWith('/') || c.logoUrl.startsWith('https://')) ? c.logoUrl : null,
        dashboards: dashboardsFor(clientNames(c)).map((d) => ({ key: d.key, label: d.label, region: d.region ?? null })),
      })),
    },
  });
}
