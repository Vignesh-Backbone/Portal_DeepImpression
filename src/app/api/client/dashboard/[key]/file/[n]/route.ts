import { NextRequest, NextResponse } from 'next/server';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { inRegions } from '@/lib/clientPortal/dashboards';
import { commandCentreAccount, loadDashboardFile } from '@/lib/commandCentreDrive';
import { fileResponse } from '@/lib/dashboardFileResponse';

export const maxDuration = 60;

/** One of the workbooks behind a client's own dashboard (its Download button), as the engine last saved it on Drive. */
export async function GET(req: NextRequest, props: { params: Promise<{ key: string; n: string }> }) {
  const { key, n } = await props.params;
  const { viewer, error } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (error === 'signed-out') return NextResponse.redirect(new URL('/login', req.url));
  if (!viewer || !inRegions(dashboardsFor(viewer.client.names), viewer.regions).some((d) => d.key === key)) return new NextResponse('Not found', { status: 404 });
  if (!commandCentreAccount()) return new NextResponse('Not available just now. Please try again later.', { status: 503 });
  try {
    const f = await loadDashboardFile(key, Number(n));
    return f ? fileResponse(f) : new NextResponse('This report has not been saved yet.', { status: 404 });
  } catch (e) {
    console.error('client dashboard file:', key, n, (e as Error).message);
    return new NextResponse('Could not load this report just now. Please try again in a minute.', { status: 502 });
  }
}
