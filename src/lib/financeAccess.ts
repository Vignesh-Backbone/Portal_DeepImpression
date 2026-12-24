import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { hasModule, type FinanceModule, type FinanceUser } from '@/lib/finance/scope';

/**
 * The guard for every Sales Funnel and Finance route.
 *  - Sales Funnel: admins are always allowed and see everything; anyone else must have been given it, and sees only their own records.
 *  - Finance: only the owner and the people he has named (see scope.ts). They all see everything. Admin alone is not enough.
 *  - Never for API tokens (these hold money data), so an MCP token cannot read it.
 */
export async function requireFinance(module: FinanceModule): Promise<{ user: FinanceUser; error: null } | { user: null; error: NextResponse }> {
  if ((await headers()).get('authorization')) {
    return { user: null, error: NextResponse.json({ error: 'Not available with an API token.' }, { status: 403 }) };
  }
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };

  const row = await prisma.user.findUnique({ where: { id: a.user.id }, select: { moduleAccess: true, isActive: true, email: true } });
  if (!row?.isActive || !hasModule({ role: a.user.role, moduleAccess: row.moduleAccess, email: row.email }, module)) {
    return { user: null, error: NextResponse.json({ error: 'You do not have access to this section.' }, { status: 403 }) };
  }
  return { user: { id: a.user.id, isAdmin: module === 'finance' || a.user.role === 'ADMIN' }, error: null };
}
