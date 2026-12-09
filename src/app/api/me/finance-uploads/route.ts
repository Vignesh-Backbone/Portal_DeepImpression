import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { kindsOf } from '@/lib/finance/pnl/uploaders';
import { lastUploads } from '@/lib/finance/pnl/uploadersDb';

/** The weekly finance files I am asked to upload, and when each was last uploaded. Empty for everyone else. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { isActive: true, finUploads: true } });
  const kinds = row?.isActive ? kindsOf(row.finUploads) : [];
  if (!kinds.length) return NextResponse.json({ data: { kinds: [], last: {}, through: {}, accounts: [] } });
  const [{ last, through }, accounts] = await Promise.all([
    lastUploads(kinds),
    kinds.includes('BANK') ? prisma.bankTxn.findMany({ distinct: ['account'], select: { account: true } }) : Promise.resolve([]),
  ]);
  return NextResponse.json({ data: { kinds, last, through, accounts: accounts.map((a) => a.account).sort() } });
}
