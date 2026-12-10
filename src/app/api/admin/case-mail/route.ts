import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { disconnectGmail, loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { repairCaseMail, scanCaseMail } from '@/lib/caseMailSync';
import { CASE_MAILBOX } from '@/lib/caseMail';

export const maxDuration = 60;

/** GET: is the case mailbox connected, when was it last read, case IDs that matched no brand. */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const st = await loadCaseMail();
  return NextResponse.json({ data: { mailbox: CASE_MAILBOX, connected: !!st.refreshToken, email: st.email ?? null, connectedAt: st.connectedAt ?? null, lastScanAt: st.lastScanAt ?? null, lastScan: st.lastScan ?? null, unmatched: st.unmatched ?? [] } });
}

/** POST { days, pageToken? }: read one stretch of mails. The page calls again with `next` until it is null. */
export async function POST(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const b = await req.json().catch(() => ({})) as { days?: number; pageToken?: string | null; clearUnmatched?: boolean };
  if ((b as { repair?: boolean }).repair) return NextResponse.json({ data: await repairCaseMail() });
  if (b.clearUnmatched) { await saveCaseMail({ unmatched: [] }); return NextResponse.json({ data: { ok: true } }); }
  const days = Math.min(365, Math.max(1, Math.round(Number(b.days) || 2)));
  try { return NextResponse.json({ data: await scanCaseMail(days, b.pageToken, 45_000) }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}

export async function DELETE() {
  const { error } = await requireAdmin();
  if (error) return error;
  await disconnectGmail();
  return NextResponse.json({ data: { ok: true } });
}
