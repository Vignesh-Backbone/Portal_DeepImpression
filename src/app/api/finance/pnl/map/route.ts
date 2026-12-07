import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { key } from '@/lib/finance/pnl/sheet';
import { requirePnl } from '@/lib/finance/pnl/server';
import { mapLedger } from '@/lib/finance/pnl/schemas';

/**
 * Says where a Tally ledger belongs: { ledger, lineId } counts it towards that plan line (and takes it off any other line);
 * { ledger, ignore: true } leaves it out of the P&L (bank, cash, loans, GST ledgers…); { ledger, ignore: false } brings it back.
 */
export async function POST(req: Request) {
  const { error } = await requirePnl();
  if (error) return error;
  const p = mapLedger.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const { ledger, lineId, ignore } = p.data;
  const k = key(ledger);

  if (ignore !== undefined) {
    const s = await prisma.companySettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {}, select: { pnlIgnoredLedgers: true } });
    const rest = s.pnlIgnoredLedgers.filter((l) => key(l) !== k);
    await prisma.companySettings.update({ where: { id: 'singleton' }, data: { pnlIgnoredLedgers: ignore ? [...rest, ledger] : rest } });
    return NextResponse.json({ data: { ok: true } });
  }
  if (!lineId) return NextResponse.json({ error: 'Choose the line this ledger belongs to.' }, { status: 400 });
  const line = await prisma.pnlLine.findUnique({ where: { id: lineId } });
  if (!line) return NextResponse.json({ error: 'That line no longer exists.' }, { status: 404 });

  const holders = (await prisma.pnlLine.findMany({ where: { fy: line.fy } })).filter((h) => h.aliases.some((a) => key(a) === k));
  const s = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { pnlIgnoredLedgers: true } });
  await prisma.$transaction([
    ...(s?.pnlIgnoredLedgers.some((l) => key(l) === k) ? [prisma.companySettings.update({ where: { id: 'singleton' }, data: { pnlIgnoredLedgers: s.pnlIgnoredLedgers.filter((l) => key(l) !== k) } })] : []),
    ...holders.filter((h) => h.id !== line.id).map((h) => prisma.pnlLine.update({ where: { id: h.id }, data: { aliases: h.aliases.filter((a) => key(a) !== k) } })),
    prisma.pnlLine.update({ where: { id: line.id }, data: { aliases: [...line.aliases.filter((a) => key(a) !== k), ledger] } }),
  ]);
  return NextResponse.json({ data: { ok: true } });
}
