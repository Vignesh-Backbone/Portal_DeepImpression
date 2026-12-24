import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canUploadFinance, hasModule, isFinanceOwner } from '@/lib/finance/scope';

/** What the signed-in person may open: used by the pages and the sidebar. Never an error, just yes or no. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const none = { data: { sales: false, finance: false, isAdmin: false, isOwner: false, asked: false, upload: false } };
  if ((await headers()).get('authorization')) return NextResponse.json(none);

  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true, isActive: true, role: true, email: true } });
  if (!row?.isActive) return NextResponse.json(none);
  const u = { role: user.role, moduleAccess: row.moduleAccess, email: row.email };
  // someone outside Finance who has been asked to explain an entry gets the Finance link, and sees only those questions
  const finance = hasModule(u, 'finance');
  const asked = !finance && (await prisma.finQuery.count({ where: { toId: user.id } })) > 0;
  return NextResponse.json({ data: { sales: hasModule(u, 'sales'), finance, asked, upload: !finance && canUploadFinance(u), isAdmin: user.role === 'ADMIN', isOwner: isFinanceOwner(row.email) } });
}
