import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { mayManageClientLogins } from '@/lib/clientPortal/manage';
import { dashboardsFor } from '@/lib/clientPortal/dashboards';
import { clientNames } from '@/lib/commandCentreScope';
import { enabledFor } from '@/lib/clientReports/server';
import { MARKET, privatePagesFor } from '@/lib/marketDashboard';
import { brandExtraPaths, brandLoginId, isNonClientName } from '@/lib/nonClients';

export const dynamic = 'force-dynamic';

type Link = { label: string; href: string };

/**
 * "Non-client dashboards": the dashboards-only brands this person may see.
 *   A private brand (HAMMER): only for the people its page names, who also manage its brand logins.
 *   A dashboards-only client (Bharat Roots): as on "Client dashboards" before: everyone who sees every client, and its account lead.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const pages = user.viewingAs ? [] : privatePagesFor(user.id);
  const all = seesEveryClient(user);
  const clients = (await prisma.client.findMany({
    where: { status: 'ACTIVE', ...(all ? {} : { accountLeadId: user.id }) },
    select: { id: true, name: true, logoUrl: true, brands: true, accountLeadId: true, accountLead: { select: { name: true } } },
    orderBy: { name: 'asc' },
  })).filter((c) => isNonClientName(c.name));

  const ids = [...pages.map((p) => brandLoginId(p.slug)), ...clients.map((c) => c.id)];
  const [logins, published, people] = await Promise.all([
    ids.length ? prisma.clientUser.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, isActive: true }, _count: { _all: true } }) : [],
    prisma.clientReport.findMany({
      where: { clientId: { in: clients.filter((c) => enabledFor(c.name)).map((c) => c.id) }, status: 'ACTIVE', currentVersionId: { not: null } },
      select: { id: true, clientId: true, title: true, currentVersionId: true }, orderBy: { createdAt: 'asc' },
    }),
    // who else may open each private page, by first name
    pages.length ? prisma.user.findMany({ where: { id: { in: [...new Set(pages.flatMap((p) => MARKET[p.slug].onlyFor ?? []))] } }, select: { id: true, name: true } }) : [],
  ]);
  const count = new Map(logins.map((l) => [l.clientId, l._count._all]));
  const nameOf = new Map(people.map((p) => [p.id, p.name.trim().split(/\s+/)[0]]));

  const brands = [
    ...pages.map((p) => ({
      key: p.slug, name: p.label, logoUrl: MARKET[p.slug].logo ?? null, clientId: null as string | null,
      who: `Only ${(MARKET[p.slug].onlyFor ?? []).map((id) => nameOf.get(id)).filter(Boolean).join(' and ')} can open this`,
      loginsId: brandLoginId(p.slug), logins: count.get(brandLoginId(p.slug)) ?? 0, manage: true, isPrivate: true,
      links: [{ label: `${p.label} dashboard`, href: p.href }, { label: 'Profit and loss', href: brandExtraPaths(p.href).pnl }, { label: 'Prices and costs', href: brandExtraPaths(p.href).prices }, { label: 'Account reconciliation', href: brandExtraPaths(p.href).reco }] as Link[],
    })),
    ...(await Promise.all(clients.map(async (c) => ({
      key: c.id, name: c.name, clientId: c.id as string | null,
      logoUrl: c.logoUrl && (c.logoUrl.startsWith('/') || c.logoUrl.startsWith('https://')) ? c.logoUrl : null,
      who: c.accountLead?.name ? `Looked after by ${c.accountLead.name}` : 'No account lead',
      loginsId: c.id, logins: count.get(c.id) ?? 0, manage: await mayManageClientLogins(user, c.id), isPrivate: false,
      links: [
        { label: 'What the brand sees', href: `/client?as=${encodeURIComponent(c.id)}` },
        ...dashboardsFor(clientNames(c)).map((d) => ({ label: `${d.region ? `${d.region} · ` : ''}${d.label}`, href: `/api/client/dashboard/${d.key}?as=${encodeURIComponent(c.id)}` })),
        ...published.filter((r) => r.clientId === c.id).map((r) => ({ label: r.title, href: `/api/client-reports/versions/${encodeURIComponent(r.currentVersionId as string)}/preview` })),
      ] as Link[],
    })))),
  ];
  return NextResponse.json({ data: { brands } }, { headers: { 'Cache-Control': 'private, no-store' } });
}
