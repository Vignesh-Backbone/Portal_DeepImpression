import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';

/** GET (admin) - money received from this client, found in Finance by the name it is entered under. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { error } = await requireAdmin();
  if (error) return error;
  const client = await prisma.client.findUnique({ where: { id }, select: { name: true, financeParty: true } });
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

  const party = (client.financeParty?.trim() || client.name).trim();
  // Indian financial year: April to March
  const now = new Date();
  const fyStartYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const fyStart = `${fyStartYear}-04-01`;
  const rows = await prisma.ledgerEntry.findMany({
    where: { direction: 'IN', party: { contains: party, mode: 'insensitive' } },
    orderBy: { date: 'desc' }, select: { date: true, amount: true },
  });
  const thisYear = rows.filter((r) => r.date >= fyStart);
  return NextResponse.json({
    data: {
      party, financialYear: `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
      receivedThisYear: Math.round(thisYear.reduce((n, r) => n + r.amount, 0)), paymentsThisYear: thisYear.length,
      receivedAllTime: Math.round(rows.reduce((n, r) => n + r.amount, 0)), lastPaymentOn: rows[0]?.date ?? null,
    },
  });
}
