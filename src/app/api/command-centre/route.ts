import { NextRequest, NextResponse } from 'next/server';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { DriveError } from '@/lib/google/drive';
import { parsePeriod } from '@/lib/commandCentre';
import { DASHBOARDS, commandCentreAccount, loadCommandCentre } from '@/lib/commandCentreDrive';
import { istDayKey } from '@/lib/recurringSchedule';
import { RETIRED_BRANDS, walletAlerts, walletsOf } from '@/lib/kamHome';
import { walletRows } from '@/lib/kamHomeData';

export const maxDuration = 60;

/**
 * Each brand over the period asked for (?period=7d|mtd|30d|60d|custom&from=&to=) against the stretch before, with alerts.
 * Admins and Operations get every brand; a KAM gets only their own. Read from the daily files on Google Drive.
 */
export async function GET(req: NextRequest) {
  const { scope, error } = await requireCommandCentre();
  if (error) return error;
  if (!commandCentreAccount()) return NextResponse.json({ error: 'The Command Centre is not connected to Google Drive yet. Add its read-only Google account in the server settings and share the brand data folders with it.' }, { status: 503 });
  try {
    const q = req.nextUrl.searchParams, period = parsePeriod(q.get('period'), q.get('from'), q.get('to'));
    const data = await loadCommandCentre(istDayKey(), q.get('fresh') === '1', period, (slug) => !RETIRED_BRANDS.includes(slug) && (scope.all || canSee(scope, slug)));
    // a low ads balance (typed in on My Brands) joins the alerts, so the daily run makes a task of it for the KAM
    const rows = await walletRows(data.brands).catch(() => []);
    const low = rows.length ? data.brands.filter((b) => !RETIRED_BRANDS.includes(b.slug)).flatMap((b) => walletAlerts(walletsOf(b, rows, istDayKey()))) : [];
    if (low.length) data.alerts = [...data.alerts, ...low].sort((a, b) => (a.level === b.level ? a.brandName.localeCompare(b.brandName) : a.level === 'critical' ? -1 : 1));
    const dashboards = Object.entries(DASHBOARDS).filter(([, d]) => canSee(scope, d.brand)).map(([key, d]) => ({ key, label: d.label }));
    // only people who see everything are told which Google account reads the files and which files failed
    return NextResponse.json({ data: { ...data, period, today: istDayKey(), allBrands: scope.all, account: scope.all ? commandCentreAccount() : null, unreadable: scope.all ? data.unreadable : [], dashboards } });
  } catch (e) {
    const msg = e instanceof DriveError ? e.message : 'Could not read the Command Centre files from Google Drive.';
    console.error('command-centre:', (e as Error).message);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
