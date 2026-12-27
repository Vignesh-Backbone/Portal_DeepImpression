import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';
import { publicView } from '@/lib/approvalRequestsServer';

/**
 * GET: client approval requests across brands, newest first. Admins and the people who see every brand get all of
 * them; everyone else gets the ones for the clients they lead and the ones they sent themselves.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const all = user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id);
  const mine = all ? [] : (await prisma.client.findMany({ where: { accountLeadId: user.id }, select: { id: true } })).map((c) => c.id);
  const rows = await prisma.approvalRequest.findMany({ where: all ? {} : { OR: [{ clientId: { in: mine } }, { createdById: user.id }] }, orderBy: { createdAt: 'desc' }, take: 300 });
  const [people, clients] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, name: true } }),
    prisma.client.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.clientId))] } }, select: { id: true, name: true } }),
  ]);
  const nameOf = new Map(people.map((p) => [p.id, p.name])), clientOf = new Map(clients.map((c) => [c.id, c.name]));
  return NextResponse.json({ data: rows.map((r) => ({ ...publicView(r, nameOf.get(r.createdById) ?? null), clientName: clientOf.get(r.clientId) ?? 'Client' })) });
}
