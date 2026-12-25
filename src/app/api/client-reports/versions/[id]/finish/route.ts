import { NextRequest, NextResponse } from 'next/server';
import { finishUpload, forVersion, previewAddress } from '@/lib/clientReports/server';

export const maxDuration = 60;

/** POST - checks the files of this version arrived whole and are real .html/.xlsx, stores them, and gives a preview link. */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await forVersion(id);
  if (ctx instanceof NextResponse) return ctx;
  const r = await finishUpload(ctx, ctx.report, ctx.version);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({
    versionId: ctx.version.id, versionNumber: ctx.version.number, state: 'DRAFT', previewUrl: previewAddress(ctx.version.id),
    note: 'This is a draft: the client still sees the published version. The preview link opens for signed-in Desk staff.',
  });
}
