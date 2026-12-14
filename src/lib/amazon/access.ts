import { prisma } from '@/lib/prisma';
import type { AuthenticatedUser } from '@/lib/requireAuth';
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';

// Who may see which Amazon ad accounts. Every check is per client, so a brand login can be added later with the same
// rule (a brand sees only its own client). Today, for staff:
//   admins, the Operations team and SEES_ALL_PEOPLE: every client;
//   everyone else: the clients they are the account lead (KAM) of.
// Only accounts an admin has switched on and linked to a client are ever shown to non-admins.

export type AmazonScope = { all: true } | { all: false; clientIds: string[] };

const SEES_ALL_DEPT = /^(operations|ops)$/i;

export async function amazonScopeOf(user: Pick<AuthenticatedUser, 'id' | 'role' | 'department'>): Promise<AmazonScope> {
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id) || SEES_ALL_DEPT.test((user.department ?? '').trim())) return { all: true };
  const clients = await prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } });
  return { all: false, clientIds: clients.map((c) => c.id) };
}

export function canSeeClient(scope: AmazonScope, clientId: string | null | undefined): boolean {
  if (!clientId) return false;
  return scope.all || scope.clientIds.includes(clientId);
}

/** Prisma filter for the accounts a scope may see (enabled and linked; admins pass includeAll to see everything). */
export function accountWhere(scope: AmazonScope, opts: { includeAll?: boolean } = {}) {
  if (opts.includeAll) return {};
  return scope.all
    ? { isEnabled: true, clientId: { not: null } }
    : { isEnabled: true, clientId: { in: scope.clientIds } };
}
