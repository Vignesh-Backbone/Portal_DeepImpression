import { gzipSync } from 'zlib';
import { NextRequest, NextResponse } from 'next/server';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { DASHBOARDS, commandCentreAccount, dashboardFiles, loadDashboardPage } from '@/lib/commandCentreDrive';
import { withDownloads } from '@/lib/dashboardDownload';
import { withLook } from '@/lib/dashboardLook';

export const maxDuration = 60;

const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Dashboard</h2><p>${text}</p><p><a href="/command-centre">← Command Centre</a></p></body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });

/**
 * A brand's full dashboard (admins and Operations: any; a KAM: only their own brands), exactly as its engine last saved it on Google Drive. Each is a whole page of its
 * own, so it opens in its own tab. The pages run to several MB, so they are sent compressed.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ key: string }> }) {
  const { key } = await props.params;
  const { scope, error } = await requireCommandCentre();
  if (error) return error.status === 401 ? NextResponse.redirect(new URL('/login', req.url)) : note('You do not have access to this dashboard.', 403);
  if (!Object.hasOwn(DASHBOARDS, key)) return note('There is no dashboard at this address.', 404);
  if (!canSee(scope, DASHBOARDS[key].brand)) return note('You do not have access to this dashboard.', 403);
  if (!commandCentreAccount()) return note('The Command Centre is not connected to Google Drive yet.', 503);
  try {
    const page = await loadDashboardPage(key, req.nextUrl.searchParams.get('fresh') === '1');
    if (!page) return note('This dashboard has not been saved to Google Drive yet.', 404);
    const html = withDownloads(withLook(page.html), dashboardFiles(key, `/api/command-centre/dashboard/${key}`), DASHBOARDS[key].label.replace(' · ', ' '));
    const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
    if (!/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) return new Response(new Blob([html]).stream(), { headers });
    return new Response(new Uint8Array(gzipSync(html)), { headers: { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
  } catch (e) {
    console.error('command-centre dashboard:', key, (e as Error).message);
    return note('Could not read this dashboard from Google Drive. Try again in a minute.', 502);
  }
}
