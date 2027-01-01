/**
 * Who may add, invite and switch off a client's portal logins: admins, Arun, and the client's own KAM (account lead).
 * A private brand's logins (HAMMER, kept under "brand:<slug>"): only the people its page names, and never while an
 * admin is viewing Desk as someone else.
 */
import { prisma } from '@/lib/prisma';
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';
import { brandOfLoginId, isBrandLoginId, mayManageBrandLogins } from '@/lib/nonClients';

export async function mayManageClientLogins(user: { id: string; role: string; viewingAs?: unknown }, clientId: string): Promise<boolean> {
  if (isBrandLoginId(clientId)) {
    const brand = brandOfLoginId(clientId);
    return !!brand && !user.viewingAs && mayManageBrandLogins(brand, user.id);
  }
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id)) return true;
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { accountLeadId: true } });
  return !!c?.accountLeadId && c.accountLeadId === user.id;
}
