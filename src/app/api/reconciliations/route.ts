import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { commandCentreAccount } from '@/lib/commandCentreDrive';
import { recoRows } from '@/lib/recoSection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** "Reconciliations": the account reconciliation workbooks on Drive the signed-in person may see. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const head = { 'Cache-Control': 'private, no-store' };
  if (!commandCentreAccount()) return NextResponse.json({ error: 'Reconciliations are not available just now.' }, { status: 503, headers: head });
  try {
    return NextResponse.json({ data: await recoRows(user) }, { headers: head });
  } catch (e) {
    console.error('reconciliations list:', (e as Error).message);
    return NextResponse.json({ error: 'Could not load the reconciliations just now. Please try again in a minute.' }, { status: 502, headers: head });
  }
}
