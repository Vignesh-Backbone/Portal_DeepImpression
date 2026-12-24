/** Questions on finance entries: who may see, ask, reply and close. Database side. */
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { hasModule } from '@/lib/finance/scope';

export interface Note { byId: string; by: string; at: string; text: string }
export const notes = (v: unknown): Note[] =>
  Array.isArray(v) ? v.flatMap((n) => (n && typeof n === 'object' && typeof (n as Note).text === 'string' ? [{ byId: String((n as Note).byId ?? ''), by: String((n as Note).by ?? ''), at: String((n as Note).at ?? ''), text: (n as Note).text }] : [])) : [];

/**
 * Anyone signed in may reach the questions, but what they get differs: a Finance person sees and manages every
 * question; anyone else sees only the questions put to them. Never an API token.
 */
export async function requireAsker(): Promise<{ user: { id: string; name: string; finance: boolean }; error: null } | { user: null; error: NextResponse }> {
  if ((await headers()).get('authorization')) return { user: null, error: NextResponse.json({ error: 'Not available with an API token.' }, { status: 403 }) };
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  const row = await prisma.user.findUnique({ where: { id: a.user.id }, select: { name: true, moduleAccess: true, isActive: true, email: true } });
  if (!row?.isActive) return { user: null, error: NextResponse.json({ error: 'You do not have access to this section.' }, { status: 403 }) };
  return { user: { id: a.user.id, name: row.name, finance: hasModule({ role: a.user.role, moduleAccess: row.moduleAccess, email: row.email }, 'finance') }, error: null };
}
