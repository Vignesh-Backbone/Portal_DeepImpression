/** Who works in the WMS: admins and the Operations / Warehousing teams. Client access comes with the client login. */
import { NextResponse } from 'next/server';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';

const TEAM = /^(operations|ops|warehous\w*)$/i;
export const canUseWms = (u: Pick<AuthenticatedUser, 'role' | 'department'>) => u.role === 'ADMIN' || TEAM.test((u.department ?? '').trim());

export async function requireWms(): Promise<{ user: AuthenticatedUser; error: null } | { user: null; error: NextResponse }> {
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  if (!canUseWms(a.user)) return { user: null, error: NextResponse.json({ error: 'The warehouse section is for the Operations and Warehousing teams.' }, { status: 403 }) };
  return { user: a.user, error: null };
}

export const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
