import { NextRequest, NextResponse } from 'next/server';
import { loadBooks, requireBooks } from '@/lib/finance/books/server';

/** Everything Finance shows for one financial year (?fy=2026 is FY 2026-27): bank, salaries and Tally, as uploaded. */
export async function GET(req: NextRequest) {
  const { error } = await requireBooks();
  if (error) return error;
  const fy = Number(req.nextUrl.searchParams.get('fy')) || undefined;
  return NextResponse.json({ data: await loadBooks(fy) });
}
