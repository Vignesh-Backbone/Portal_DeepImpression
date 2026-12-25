import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createReport, enabledFor, forClient, listReports } from '@/lib/clientReports/server';

/** GET - this client's reports with their versions and link status. `enabled` is false for a client without Reports. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { error } = await requireAuth();
  if (error) return error;
  const client = await prisma.client.findUnique({ where: { id }, select: { name: true } });
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  if (!enabledFor(client.name)) return NextResponse.json({ enabled: false, canManage: false, reports: [] });
  const ctx = await forClient(id);
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json({ enabled: true, canManage: ctx.canManage, reports: await listReports(ctx) });
}

/** POST { title, brand? } - a new, empty report. Its private link exists from the start but shows nothing until a version is published. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await forClient(id);
  if (ctx instanceof NextResponse) return ctx;
  const body = await req.json().catch(() => null) as { title?: unknown; brand?: unknown } | null;
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const brand = typeof body?.brand === 'string' && body.brand.trim() ? body.brand.trim().slice(0, 120) : null;
  if (!title) return NextResponse.json({ error: 'Give the report a title, for example "Amazon P&L".' }, { status: 400 });
  const report = await createReport(ctx, title, brand);
  return NextResponse.json({ id: report.id, title: report.title, brand: report.brand }, { status: 201 });
}
