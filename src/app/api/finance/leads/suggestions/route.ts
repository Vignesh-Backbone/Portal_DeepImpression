import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { scanSalesSignals } from '@/lib/finance/salesSignalsServer';

export const maxDuration = 60;

/** GET: the "Add to sales funnel?" suggestions waiting for a yes (admins only: they come from the admins' calendars and tasks). */
export async function GET() {
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  if (!user.isAdmin) return NextResponse.json({ data: [] });
  const rows = await prisma.salesSuggestion.findMany({ where: { status: 'OPEN' }, orderBy: { updatedAt: 'desc' }, take: 50 });
  return NextResponse.json({ data: rows });
}

/** POST: look for new hints now (the same as the scheduled run). */
export async function POST() {
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  if (!user.isAdmin) return NextResponse.json({ error: 'Only an admin can do this.' }, { status: 403 });
  try { return NextResponse.json({ data: await scanSalesSignals() }); }
  catch (e) { console.error('sales signals', e); return NextResponse.json({ error: 'Could not look for new hints. Please try again.' }, { status: 502 }); }
}
