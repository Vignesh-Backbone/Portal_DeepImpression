import { NextRequest, NextResponse } from 'next/server';
import { forVersion, viewPath } from '@/lib/clientReports/server';
import { siteUrl } from '@/lib/env';

/** GET - for signed-in staff: opens this version in the same locked-down way the client would see it, for a few minutes. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await forVersion(id);
  if (ctx instanceof NextResponse) return ctx.status === 401 ? NextResponse.redirect(`${siteUrl()}/login`) : ctx;
  if (ctx.version.status === 'UPLOADING') return NextResponse.json({ error: 'This version is still uploading.' }, { status: 409 });
  return NextResponse.redirect(`${siteUrl()}${viewPath('preview', ctx.version.id, true)}`, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
