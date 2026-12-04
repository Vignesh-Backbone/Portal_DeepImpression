import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { getLeaveSummary } from '@/lib/leaveBalance';

/** The signed-in person's paid-leave balance for this accounting year (1.5 days a month, April to March). */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  try {
    return NextResponse.json({ data: await getLeaveSummary(user.id) });
  } catch (e) {
    console.error('leave balance failed', e);
    return NextResponse.json({ error: 'Could not load your leave balance just now. Please try again.' }, { status: 500 });
  }
}
