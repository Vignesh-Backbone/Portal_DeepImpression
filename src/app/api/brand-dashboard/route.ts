import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { privatePagesFor } from '@/lib/marketDashboard';
import { NON_CLIENT_NAMES, isNonClientName } from '@/lib/nonClients';

/**
 * For the menu: the private brand dashboards the signed-in person may open (empty for everyone else), and whether
 * they have anything under "Non-client dashboards": a private page of theirs, or a dashboards-only client they see.
 * `reco`: whether "Reconciliations" is in their menu.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const data = user.viewingAs ? [] : privatePagesFor(user.id).map(({ label, href }) => ({ label, href }));
  let section = data.length > 0 || (NON_CLIENT_NAMES.length > 0 && seesEveryClient(user));
  if (!section && NON_CLIENT_NAMES.length) {
    const led = await prisma.client.findMany({ where: { status: 'ACTIVE', accountLeadId: user.id }, select: { name: true } });
    section = led.some((c) => isNonClientName(c.name));
  }
  // "Reconciliations": everyone who sees every client, the people of a private page, and anyone who leads a client
  const reco = seesEveryClient(user) || data.length > 0 || (await prisma.client.count({ where: { status: 'ACTIVE', accountLeadId: user.id } })) > 0;
  return NextResponse.json({ data, section, reco }, { headers: { 'Cache-Control': 'private, no-store' } });
}
