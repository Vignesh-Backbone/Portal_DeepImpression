import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { recoPage } from '@/lib/brandPagesHtml';
import { commandCentreAccount } from '@/lib/commandCentreDrive';
import { recoFor } from '@/lib/recoSection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Reconciliation</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Reconciliation</h2><p>${text}</p><p><a href="/reconciliations">← Reconciliations</a></p></body>`, { status, headers: HEAD });

/** One reconciliation workbook in full. A file this person may not see answers as one that does not exist. */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return NextResponse.redirect(new URL('/login', req.url));
  if (!commandCentreAccount()) return note('Reconciliations are not available just now.', 503);
  try {
    const r = await recoFor(user, id);
    if (!r) return note('There is no reconciliation at this address.', 404);
    if (!r.reco) return note('This file is not in the reconciliation layout.', 422);
    return new NextResponse(recoPage({ label: r.label, logo: r.logo, recos: [r.reco], back: '/reconciliations', backLabel: 'Back to Reconciliations' }), { headers: HEAD });
  } catch (e) {
    console.error('reconciliation page:', id, (e as Error).message);
    return note('Could not load this reconciliation just now. Please try again in a minute.', 502);
  }
}
