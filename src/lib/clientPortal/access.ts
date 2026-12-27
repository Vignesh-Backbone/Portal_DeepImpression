/**
 * Who is looking at the client side of the portal (/client).
 *
 *   A client login: sees its own client, nothing else. It is not a staff account (see ClientUser in the schema).
 *   An admin: may open any client's page with ?as=<client id>, to check what that client sees before inviting them.
 *   A KAM: may do the same for the clients they are the account lead of (asked for by Vineeth, 10 Dec 2026).
 *   A preview is read-only: the routes that change anything refuse it.
 *
 * Everyone else is refused.
 */
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { clientNames } from '@/lib/commandCentreScope';
import { mayPreview } from '@/lib/clientPortal/preview';
import { sellsOnPos } from '@/lib/clientPortal/dashboards';
import { reportsOnlyFor } from '@/lib/clientReports/server';

export { mayPreview };

export interface ClientViewer {
  /** The person: a client login, or the admin previewing. */
  name: string;
  email: string;
  preview: boolean;
  /** Countries this login is limited to ("UAE"); empty = every country of the client. A preview sees everything. */
  regions: string[];
  client: { id: string; name: string; logoUrl: string | null; names: string[]; /** Its page shows its published reports (the P&L) and nothing else. */ reportsOnly?: boolean; /** Its logins see the shared warehouse pool. */ warehouse: boolean; /** It sells through a retail partner (RK World): its logins see Billing. */ retail?: boolean; /** It has Flipkart purchase orders (or sells that way): its logins see Orders. */ orders?: boolean; /** Its Amazon seller or vendor account is connected, or Desk reads its Amazon Ads account: its logins see the Amazon page. */ amazon?: boolean };
}

export type ClientView = { viewer: ClientViewer; error: null } | { viewer: null; error: 'signed-out' | 'forbidden' | 'no-client' };

export async function clientViewer(asClientId?: string | null): Promise<ClientView> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const session = (await auth()) as any;
  const c = session?.client as { id?: string; clientId?: string; name?: string; email?: string } | undefined;
  let clientId: string | null = null, name = '', email = '', preview = false, regions: string[] = [];
  if (c?.id && c.clientId) {
    // the session callback has already checked the login is still active
    clientId = c.clientId; name = c.name ?? ''; email = c.email ?? '';
    regions = (await prisma.clientUser.findUnique({ where: { id: c.id }, select: { regions: true } }))?.regions ?? [];
  } else {
    const a = await requireAuth();
    if (a.error) return { viewer: null, error: 'signed-out' };
    if (a.user.viewingAs) return { viewer: null, error: 'forbidden' };
    if (!asClientId) return { viewer: null, error: a.user.role === 'ADMIN' ? 'no-client' : 'forbidden' };
    clientId = asClientId; name = a.user.name; preview = true;
    if (a.user.role !== 'ADMIN') {
      const lead = await prisma.client.findUnique({ where: { id: clientId }, select: { accountLeadId: true } });
      if (!mayPreview(a.user, lead)) return { viewer: null, error: 'forbidden' };
    }
  }
  const [client, settings, retailBrands, pos, amazon, amazonAds] = await Promise.all([
    prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, logoUrl: true, brands: true, status: true } }),
    prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { wmsPoolClientId: true, wmsPoolSheetId: true } }),
    prisma.retailBrand.count({ where: { clientId } }),
    prisma.flipkartPo.count({ where: { clientId, needsCheck: false } }),
    prisma.amazonSellerConnection.count({ where: { clientId } }),
    prisma.amazonAdAccount.findMany({ where: { clientId, isEnabled: true }, select: { hiddenAt: true } }).then((l) => l.filter((x) => !x.hiddenAt).length), // a null filter would miss accounts that have no hiddenAt field
  ]);
  if (!client || (!preview && client.status !== 'ACTIVE')) return { viewer: null, error: 'no-client' };
  return { viewer: { name, email, preview, regions, client: { id: client.id, name: client.name, logoUrl: client.logoUrl, names: clientNames(client), reportsOnly: reportsOnlyFor(client.name), warehouse: !!settings?.wmsPoolSheetId && settings.wmsPoolClientId === client.id, retail: retailBrands > 0, orders: pos > 0 || sellsOnPos(clientNames(client)), amazon: amazon + amazonAds > 0 } }, error: null };
}

export { dashboardsFor } from '@/lib/clientPortal/dashboards';
