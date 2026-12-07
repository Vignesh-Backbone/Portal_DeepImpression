import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { readSheets, key } from '@/lib/finance/pnl/sheet';
import { readPlanWorkbook } from '@/lib/finance/pnl/plan';
import { readUpload, requirePnl } from '@/lib/finance/pnl/server';

/**
 * Loads the plan from the cashflow workbook (Income and Expenses sheets). Replaces that year's plan lines;
 * Tally names already mapped to a line are kept when the line comes back with the same name.
 */
export async function POST(req: Request) {
  const { user, error } = await requirePnl();
  if (error) return error;
  const up = await readUpload(req);
  if ('error' in up) return up.error;

  let parsed: ReturnType<typeof readPlanWorkbook>;
  try { parsed = readPlanWorkbook(readSheets(up.bytes)); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read that workbook.' }, { status: 400 }); }

  const old = await prisma.pnlLine.findMany({ where: { fy: parsed.fy }, select: { kind: true, name: true, aliases: true } });
  const keep = new Map(old.map((l) => [l.kind + key(l.name), l.aliases]));
  await prisma.$transaction([
    prisma.pnlLine.deleteMany({ where: { fy: parsed.fy } }),
    prisma.pnlLine.createMany({ data: parsed.lines.map((l) => ({
      fy: parsed.fy, kind: l.kind, section: l.group, name: l.name, kam: l.kam, gstRate: l.gstRate, tdsRate: l.tdsRate,
      plan: l.plan, sortOrder: l.sortOrder, aliases: keep.get(l.kind + key(l.name)) ?? [],
    })) }),
  ]);
  const upload = await prisma.finUpload.create({ data: { kind: 'PLAN', fileName: up.name, rows: parsed.lines.length, replaced: old.length, from: `${parsed.fy}-04-01`, to: `${parsed.fy + 1}-03-31`, uploadedById: user.id, uploadedByName: user.name } });
  await createAuditLog(user.id, 'PNL_PLAN_IMPORTED', upload.id, 'FinUpload', { Lines: { before: old.length, after: parsed.lines.length } });
  return NextResponse.json({ data: { fy: parsed.fy, lines: parsed.lines.length, replaced: old.length } });
}
