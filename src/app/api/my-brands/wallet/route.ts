import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';

const amount = (v: unknown): number | null | undefined => {
  if (v === null || v === '') return null;
  if (v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : undefined;
};

/**
 * Save the ads balance of one brand on one platform: { brand, platform, balance?, lowAt?, noWallet? }.
 * Anyone who can see the brand may save it (its KAM, Operations, admins). The day it was saved is kept, because the
 * ad spend after that day is taken off the balance when it is shown.
 */
export async function PUT(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  const body = (await req.json().catch(() => null)) as { brand?: unknown; platform?: unknown; balance?: unknown; lowAt?: unknown; noWallet?: unknown } | null;
  const brand = typeof body?.brand === 'string' ? body.brand.trim().toLowerCase() : '', platform = typeof body?.platform === 'string' ? body.platform.trim() : '';
  if (!/^[a-z0-9-]{2,60}$/.test(brand) || !platform || platform.length > 60) return NextResponse.json({ error: 'Pick a brand and a platform.' }, { status: 400 });
  if (!canSee(scope, brand)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  const noWallet = body?.noWallet === true, balance = noWallet ? null : amount(body?.balance), lowAt = amount(body?.lowAt);
  if (balance === undefined || (!noWallet && balance === null)) return NextResponse.json({ error: 'Type the balance as a number, 0 or more.' }, { status: 400 });
  if (lowAt === undefined && body?.lowAt !== undefined) return NextResponse.json({ error: 'Type the minimum as a number, 0 or more.' }, { status: 400 });
  const data = { balance, noWallet, ...(lowAt !== undefined ? { lowAt } : {}), updatedById: user.id, updatedByName: user.name, updatedAt: new Date() };
  const had = await prisma.adWallet.findFirst({ where: { brand, platform }, select: { id: true } });
  const row = had ? await prisma.adWallet.update({ where: { id: had.id }, data }) : await prisma.adWallet.create({ data: { brand, platform, ...data } });
  return NextResponse.json({ data: { id: row.id } });
}
