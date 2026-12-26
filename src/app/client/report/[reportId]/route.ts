import { NextRequest, NextResponse } from 'next/server';
import { clientViewer } from '@/lib/clientPortal/access';
import { publishedReportsOf, viewPath } from '@/lib/clientReports/server';
import { unavailable } from '@/lib/clientReports/pages';
import { CLIENT_VIEW_MINUTES } from '@/lib/clientReports/rules';
import { siteUrl } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * GET /client/report/<report id> - a signed-in client opens one of ITS OWN published reports (or staff, previewing as
 * that client). The report is looked up among this client's published reports only, so another client's report id gets
 * the same answer as one that does not exist. The page itself is then served sandboxed from /r/preview/v/<stamp>/...,
 * exactly like the private link: it cannot read Desk's cookies.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await props.params;
  const { viewer, error } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (error === 'signed-out') return NextResponse.redirect(`${siteUrl()}/login`);
  if (!viewer) return unavailable();
  const report = (await publishedReportsOf(viewer.client)).find((r) => r.id === reportId);
  if (!report) return unavailable();
  return NextResponse.redirect(`${siteUrl()}${viewPath('preview', report.versionId, true, 'index.html', CLIENT_VIEW_MINUTES)}`, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
