import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { allBrandsPnl } from '@/lib/amazon/sp/view/data';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// ── GET - every connected seller account's P&L by month, for the team (admin) ──
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    return NextResponse.json({ data: await allBrandsPnl() });
  } catch (e) {
    console.error('amazon sp pnl', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
