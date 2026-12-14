import { NextRequest, NextResponse } from 'next/server';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { DASHBOARDS, commandCentreAccount, loadDashboardFile } from '@/lib/commandCentreDrive';
import { fileResponse } from '@/lib/dashboardFileResponse';

export const maxDuration = 60;

/** One of the workbooks behind a brand's full dashboard (its Download button), for staff who may open that dashboard. */
export async function GET(req: NextRequest, props: { params: Promise<{ key: string; n: string }> }) {
  const { key, n } = await props.params;
  const { scope, error } = await requireCommandCentre();
  if (error) return error.status === 401 ? NextResponse.redirect(new URL('/login', req.url)) : new NextResponse('Forbidden', { status: 403 });
  if (!Object.hasOwn(DASHBOARDS, key)) return new NextResponse('Not found', { status: 404 });
  if (!canSee(scope, DASHBOARDS[key].brand)) return new NextResponse('Forbidden', { status: 403 });
  if (!commandCentreAccount()) return new NextResponse('The Command Centre is not connected to Google Drive yet.', { status: 503 });
  try {
    const f = await loadDashboardFile(key, Number(n));
    return f ? fileResponse(f) : new NextResponse('This report has not been saved to Google Drive yet.', { status: 404 });
  } catch (e) {
    console.error('command-centre dashboard file:', key, n, (e as Error).message);
    return new NextResponse('Could not read this report from Google Drive. Try again in a minute.', { status: 502 });
  }
}
