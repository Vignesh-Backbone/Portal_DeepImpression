import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { captureDoc, docCapture } from '@/lib/finance/pnl/capture';

/**
 * Called by the n8n "Invoices → P&L" workflow when an invoice or a vendor bill reaches info@ (which is in CC on every
 * invoice). Needs the shared secret in the x-capture-key header (LEAD_CAPTURE_SECRET, the same one the proposal capture uses).
 * It only records what was seen; the P&L decides whether it counts (see src/lib/finance/pnl/docs.ts).
 */
function allowed(req: Request) {
  const secret = process.env.LEAD_CAPTURE_SECRET ?? '';
  const got = req.headers.get('x-capture-key') ?? '';
  if (secret.length < 24 || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

export async function POST(req: Request) {
  if (!allowed(req)) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  const p = docCapture.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  return NextResponse.json({ data: await captureDoc(p.data) });
}
