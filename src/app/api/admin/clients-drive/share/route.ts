import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { DriveError } from '@/lib/google/drive';
import { shareClientsWithTeam } from '@/lib/clientDrive';
import { createAuditLog } from '@/lib/audit';

export const maxDuration = 60;

/** POST (admin) - give every active team member access to the Clients folder in Drive. Run again after new people join. */
export async function POST() {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const people = await prisma.user.findMany({ where: { isActive: true }, select: { email: true } });
    const r = await shareClientsWithTeam(people.map((p) => p.email));
    await createAuditLog(user.id, 'DRIVE_CLIENTS_SHARED', 'clients-folder', 'GoogleDrive', { Shared: { before: null, after: `${r.added} added, ${r.already} already had access, ${r.failed.length} failed` } });
    return NextResponse.json({ data: r });
  } catch (e) {
    return NextResponse.json({ error: e instanceof DriveError ? e.message : 'Could not share the folder. Please try again.' }, { status: 502 });
  }
}
