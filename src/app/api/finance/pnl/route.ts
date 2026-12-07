import { NextRequest, NextResponse } from 'next/server';
import { loadPnl, requirePnl } from '@/lib/finance/pnl/server';

/** Everything the P&L & Cashflow tab shows, for one financial year (?fy=2026 is FY 2026-27). Admins only. */
export async function GET(req: NextRequest) {
  const { error } = await requirePnl();
  if (error) return error;
  const fy = Number(req.nextUrl.searchParams.get('fy')) || undefined;
  return NextResponse.json({ data: await loadPnl(fy) });
}
