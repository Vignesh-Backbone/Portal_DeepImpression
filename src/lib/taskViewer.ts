/** Loads what taskVisibility.ts needs to know about the person asking: who reports to them (as manager or second manager) and which clients they lead. */
import { prisma } from '@/lib/prisma';
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';
import type { TaskViewer } from '@/lib/taskVisibility';
import type { Role } from '@prisma/client';

export async function taskViewer(user: { id: string; role: Role }): Promise<TaskViewer> {
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id)) return { id: user.id, role: user.role, all: true, reports: [], clients: [] };
  const [reports, clients] = await Promise.all([
    prisma.user.findMany({ where: { OR: [{ managerId: user.id }, { alsoReportsToIds: { has: user.id } }] }, select: { id: true } }),
    prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } }),
  ]);
  return { id: user.id, role: user.role, all: false, reports: reports.map((r) => r.id), clients: clients.map((c) => c.id) };
}
