import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { hasModule, isFinanceOwner } from '@/lib/finance/scope';

/** What the signed-in person may open: used by the pages and the sidebar. Never an error, just yes or no. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const none = { data: { sales: false, finance: false, isAdmin: false, isOwner: false } };
  if ((await headers()).get('authorization')) return NextResponse.json(none);

  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true, isActive: true, role: true, email: true } });
  if (!row?.isActive) return NextResponse.json(none);
  const u = { role: user.role, moduleAccess: row.moduleAccess, email: row.email };
  return NextResponse.json({ data: { sales: hasModule(u, 'sales'), finance: hasModule(u, 'finance'), isAdmin: user.role === 'ADMIN', isOwner: isFinanceOwner(row.email) } });
}
