/**
 * Who sees which brands in the Command Centre.
 *
 *   Leadership (admins) and the Operations team: every brand.
 *   Everyone else (the KAMs): only the brands of the clients they are the account lead of.
 *
 * A Command Centre brand is the name of its files on Drive ("bsy-noni", "tpv-philips", "boat-uae"). It belongs to a
 * client when it carries that client's name or one of its brand names. A brand that matches no client of theirs stays
 * hidden, so a naming gap can only ever show a KAM less, never another KAM's brand.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';
import { clientNames, type Scope } from '@/lib/commandCentreScope';

export { canSee, type Scope } from '@/lib/commandCentreScope';

const SEES_ALL = /^(operations|ops)$/i;

export async function scopeOf(user: Pick<AuthenticatedUser, 'id' | 'role' | 'department'>): Promise<Scope> {
  if (user.role === 'ADMIN' || SEES_ALL.test((user.department ?? '').trim())) return { all: true };
  const clients = await prisma.client.findMany({ where: { accountLeadId: user.id }, select: { name: true, brands: true } });
  return { all: false, names: [...new Set(clients.flatMap(clientNames))] };
}

/** Guard for the Command Centre routes: signed in, and allowed at least one brand. */
export async function requireCommandCentre(): Promise<{ user: AuthenticatedUser; scope: Scope; error: null } | { user: null; scope: null; error: NextResponse }> {
  const a = await requireAuth();
  if (a.error) return { user: null, scope: null, error: a.error };
  const scope = await scopeOf(a.user);
  if (!scope.all && !scope.names.length) return { user: null, scope: null, error: NextResponse.json({ error: 'No brands are assigned to you in the Command Centre yet. Ask an admin to make you the account lead of your brands.' }, { status: 403 }) };
  return { user: a.user, scope, error: null };
}
