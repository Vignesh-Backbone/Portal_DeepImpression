import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forVersion, log, managersOnly } from '@/lib/clientReports/server';

/**
 * POST - makes this version the one the client sees. The link does not change. Publishing an older version is how
 * you go back. Only an admin or the client's account lead.
 */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await forVersion(id);
  if (ctx instanceof NextResponse) return ctx;
  if (!ctx.canManage) return managersOnly();
  if (ctx.report.status !== 'ACTIVE') return NextResponse.json({ error: 'This report is archived.' }, { status: 409 });
  if (ctx.version.status !== 'DRAFT') return NextResponse.json({ error: 'This version has not finished uploading.' }, { status: 409 });
  if (ctx.report.currentVersionId === ctx.version.id) return NextResponse.json({ ok: true, publishedVersionId: ctx.version.id, versionNumber: ctx.version.number });
  const before = ctx.report.currentVersionId ? await prisma.clientReportVersion.findUnique({ where: { id: ctx.report.currentVersionId }, select: { number: true } }) : null;
  await prisma.clientReportVersion.update({ where: { id: ctx.version.id }, data: { publishedAt: new Date(), publishedById: ctx.user.id } });
  await prisma.clientReport.update({ where: { id: ctx.report.id }, data: { currentVersionId: ctx.version.id } });
  await log(ctx.user, 'PUBLISHED', ctx.report.id, { version: ctx.version.number, replaced: before?.number ?? null });
  return NextResponse.json({ ok: true, publishedVersionId: ctx.version.id, versionNumber: ctx.version.number });
}
