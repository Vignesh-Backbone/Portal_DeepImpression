import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { DriveError } from '@/lib/google/drive';
import { DASHBOARDS, commandCentreAccount, loadCommandCentre } from '@/lib/commandCentreDrive';
import { istDayKey } from '@/lib/recurringSchedule';

export const maxDuration = 60;

/** Admin only: every brand's last 7 days against the 7 before, with alerts. Read from the daily files on Google Drive. */
export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  if (!commandCentreAccount()) return NextResponse.json({ error: 'The Command Centre is not connected to Google Drive yet. Add its read-only Google account in the server settings and share the brand data folders with it.' }, { status: 503 });
  try {
    const data = await loadCommandCentre(istDayKey(), req.nextUrl.searchParams.get('fresh') === '1');
    return NextResponse.json({ data: { ...data, account: commandCentreAccount(), dashboards: Object.entries(DASHBOARDS).map(([key, d]) => ({ key, label: d.label })) } });
  } catch (e) {
    const msg = e instanceof DriveError ? e.message : 'Could not read the Command Centre files from Google Drive.';
    console.error('command-centre:', (e as Error).message);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
