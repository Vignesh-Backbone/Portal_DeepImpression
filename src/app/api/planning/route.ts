import { NextRequest, NextResponse } from 'next/server';
import { requireCommandCentre } from '@/lib/commandCentreAccess';
import { DriveError } from '@/lib/google/drive';
import { commandCentreAccount } from '@/lib/commandCentreDrive';
import { loadPlanning } from '@/lib/planningServer';

export const maxDuration = 60;

/** Planning (?month=yyyy-MM): each brand's SKUs over the two months before, the stock and PO working and the monthly plan. */
export async function GET(req: NextRequest) {
  const { scope, error } = await requireCommandCentre();
  if (error) return error;
  if (!commandCentreAccount()) return NextResponse.json({ error: 'The brand figures are not connected to Google Drive yet.' }, { status: 503 });
  try {
    return NextResponse.json({ data: await loadPlanning(scope, req.nextUrl.searchParams.get('month'), req.nextUrl.searchParams.get('fresh') === '1') });
  } catch (e) {
    console.error('planning:', (e as Error).message);
    return NextResponse.json({ error: e instanceof DriveError ? e.message : 'Could not read the brand figures from Google Drive.' }, { status: 502 });
  }
}
