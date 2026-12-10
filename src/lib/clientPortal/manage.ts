/** Who may add, invite and switch off a client's portal logins: admins, Arun, and the client's own KAM (account lead). */
import { prisma } from '@/lib/prisma';
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';

export async function mayManageClientLogins(user: { id: string; role: string }, clientId: string): Promise<boolean> {
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id)) return true;
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { accountLeadId: true } });
  return !!c?.accountLeadId && c.accountLeadId === user.id;
}
