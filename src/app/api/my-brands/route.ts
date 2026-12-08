import { NextRequest, NextResponse } from 'next/server';
import { requireCommandCentre } from '@/lib/commandCentreAccess';
import { DriveError } from '@/lib/google/drive';
import { commandCentreAccount } from '@/lib/commandCentreDrive';
import { loadKamHome } from '@/lib/kamHomeData';

export const maxDuration = 60;

/** "My Brands": each brand the person looks after, for the month so far, with plan, stock, ads balance and what needs doing. */
export async function GET(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  if (!commandCentreAccount()) return NextResponse.json({ error: 'The brand figures are not connected to Google Drive yet.' }, { status: 503 });
  try {
    return NextResponse.json({ data: { ...(await loadKamHome(scope, req.nextUrl.searchParams.get('fresh') === '1')), viewer: user.name } });
  } catch (e) {
    console.error('my-brands:', (e as Error).message);
    return NextResponse.json({ error: e instanceof DriveError ? e.message : 'Could not read the brand figures from Google Drive.' }, { status: 502 });
  }
}
