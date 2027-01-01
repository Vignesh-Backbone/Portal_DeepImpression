import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { dashboardsFor } from '@/lib/clientPortal/dashboards';
import { clientNames } from '@/lib/commandCentreScope';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';
import { enabledFor } from '@/lib/clientReports/server';
import { isNonClientName } from '@/lib/nonClients';

/**
 * The clients this staff member may see as the client sees them: every active client for admins, Arun, Anju and
 * Operations; their own clients for a KAM. With each, the client page and its full dashboards.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const all = seesEveryClient(user);
  // dashboards-only brands (Bharat Roots) have their own page, "Non-client dashboards"
  const rows = (await prisma.client.findMany({
    where: { status: 'ACTIVE', id: { notIn: [...INTERNAL_CLIENT_IDS] }, ...(all ? {} : { accountLeadId: user.id }) },
    select: { id: true, name: true, logoUrl: true, brands: true, accountLead: { select: { name: true } } },
    orderBy: { name: 'asc' },
  })).filter((c) => !isNonClientName(c.name));
  const logins = await prisma.clientUser.groupBy({ by: ['clientId'], where: { clientId: { in: rows.map((c) => c.id) }, isActive: true }, _count: { _all: true } });
  const count = new Map(logins.map((l) => [l.clientId, l._count._all]));
  // Published reports (Clients > Reports), so a brand whose dashboard is a report shows here too.
  const published = await prisma.clientReport.findMany({
    where: { clientId: { in: rows.filter((c) => enabledFor(c.name)).map((c) => c.id) }, status: 'ACTIVE', currentVersionId: { not: null } },
    select: { id: true, clientId: true, title: true, currentVersionId: true }, orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json({
    data: {
      all,
      clients: rows.map((c) => ({
        id: c.id, name: c.name, kam: c.accountLead?.name ?? null, logins: count.get(c.id) ?? 0,
        logoUrl: c.logoUrl && (c.logoUrl.startsWith('/') || c.logoUrl.startsWith('https://')) ? c.logoUrl : null,
        reports: published.filter((r) => r.clientId === c.id).map((r) => ({ id: r.id, title: r.title, versionId: r.currentVersionId as string })),
        dashboards: dashboardsFor(clientNames(c)).map((d) => ({ key: d.key, label: d.label, region: d.region ?? null })),
      })),
    },
  });
}
