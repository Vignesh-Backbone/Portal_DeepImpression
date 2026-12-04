import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';

/** Admins and the client's account lead may change its profile details; everyone signed in may read them. */
export const canManageClient = (user: Pick<AuthenticatedUser, 'id' | 'role'>, client: { accountLeadId: string | null }): boolean =>
  user.role === 'ADMIN' || (!!client.accountLeadId && client.accountLeadId === user.id);

type Loaded = { user: AuthenticatedUser; client: { id: string; name: string; accountLeadId: string | null; status: string; driveFolderId: string | null; financeParty: string | null; lastContactAt: Date | null }; error?: undefined }
  | { error: NextResponse; user?: undefined; client?: undefined };

/** Signs the caller in and finds the client, or answers 401/404 for the route. */
export async function loadClient(id: string): Promise<Loaded> {
  const { user, error } = await requireAuth();
  if (error) return { error };
  const client = await prisma.client.findUnique({
    where: { id },
    select: { id: true, name: true, accountLeadId: true, status: true, driveFolderId: true, financeParty: true, lastContactAt: true },
  });
  if (!client) return { error: NextResponse.json({ error: 'Client not found' }, { status: 404 }) };
  return { user, client };
}

export const forbidden = () => NextResponse.json({ error: 'Only an admin or this client\'s account lead can change this.' }, { status: 403 });
