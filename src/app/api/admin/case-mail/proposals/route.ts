import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { loadCaseMail } from '@/lib/google/gmail';
import { scanProposals } from '@/lib/taskMailSync';

export const maxDuration = 60;

/**
 * POST /api/admin/case-mail/proposals?days=14: catch up on proposal mails copied to info@ over a wider window (the
 * scheduled scan looks at 2 days). Admins only. Already-captured mails are skipped, so it is safe to run again.
 */
export async function POST(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  if (!(await loadCaseMail()).refreshToken) return NextResponse.json({ error: 'The info@ mailbox is not connected.' }, { status: 409 });
  const days = Math.min(60, Math.max(1, Number(req.nextUrl.searchParams.get('days')) || 14));
  try { return NextResponse.json({ data: { days, ...(await scanProposals(days, 50_000)) } }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
