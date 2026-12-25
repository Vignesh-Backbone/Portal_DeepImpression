import { NextRequest, NextResponse } from 'next/server';
import { forReport, startUpload } from '@/lib/clientReports/server';
import { cleanMonth, planUpload } from '@/lib/clientReports/rules';

/**
 * POST { files: [{ name, size }], dataUpTo?: "2026-11" } - starts a new draft version. Answers with one upload address
 * per file, good for a few minutes. The files themselves are then sent to those addresses, never in this request.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await props.params;
  const ctx = await forReport(reportId);
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.report.status !== 'ACTIVE') return NextResponse.json({ error: 'This report is archived. Bring it back before adding a version.' }, { status: 409 });
  const body = await req.json().catch(() => null) as { files?: unknown; dataUpTo?: unknown } | null;
  const plan = planUpload(body?.files);
  if (plan.error !== undefined) return NextResponse.json({ error: plan.error }, { status: 400 });
  if (body?.dataUpTo != null && body.dataUpTo !== '' && !cleanMonth(body.dataUpTo)) return NextResponse.json({ error: '"Data up to" is a month written like 2026-11.' }, { status: 400 });
  return NextResponse.json(await startUpload(ctx, ctx.report, plan.files, cleanMonth(body?.dataUpTo)), { status: 201 });
}
