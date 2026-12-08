/** Who may work on HR letters: admins, signed in to the portal itself (never an API token: letters hold pay and addresses). */
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { requireAuth } from '@/lib/requireAuth';

const tokenDenied = async () => ((await headers()).get('authorization')
  ? NextResponse.json({ error: 'Not available with an API token.' }, { status: 403 }) : null);

export async function requireHr() {
  const denied = await tokenDenied();
  if (denied) return { user: null, error: denied } as const;
  return requireAdmin();
}

/** Any signed-in person (for reading their own letters). */
export async function requireSelf() {
  const denied = await tokenDenied();
  if (denied) return { user: null, error: denied } as const;
  return requireAuth();
}

export async function emailOf(userId: string): Promise<string> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return (row?.email ?? '').trim().toLowerCase();
}
