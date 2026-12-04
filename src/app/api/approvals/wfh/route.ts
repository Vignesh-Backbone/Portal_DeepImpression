import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';

const WHO = { select: { id: true, name: true, designation: true, avatarUrl: true } } as const;

/** GET (admin) - work from home requests and leave changes waiting for a decision, plus the latest decided ones. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const LEAVE = { select: { id: true, type: true, fromDate: true, toDate: true, days: true } } as const;
  const [wfh, changes, recentWfh, recentChanges] = await Promise.all([
    prisma.wfhRequest.findMany({ where: { status: 'PENDING' }, include: { user: WHO }, orderBy: { createdAt: 'asc' } }),
    prisma.leaveChange.findMany({ where: { status: 'PENDING' }, include: { user: WHO, leave: LEAVE }, orderBy: { createdAt: 'asc' } }),
    prisma.wfhRequest.findMany({ where: { status: { not: 'PENDING' } }, include: { user: WHO }, orderBy: { createdAt: 'desc' }, take: 12 }),
    prisma.leaveChange.findMany({ where: { status: { not: 'PENDING' } }, include: { user: WHO, leave: LEAVE }, orderBy: { createdAt: 'desc' }, take: 12 }),
  ]);
  return NextResponse.json({ data: { wfh, changes, recentWfh, recentChanges } });
}
