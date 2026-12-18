import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { requireFinance } from '@/lib/financeAccess';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { finalProposalInput, recordFinalProposal } from '@/lib/finance/finalProposal';

/**
 * Add the final proposal to the sales funnel. From the Sales page (anyone with Sales access), or from Claude through the
 * Desk connector: an API token works here only for an admin, and only for this one step (the rest of Finance stays closed to tokens).
 */
export async function POST(req: NextRequest) {
  let userId: string;
  if ((await headers()).get('authorization')) {
    const a = await requireAuth();
    if (a.error) return a.error;
    if (a.user.role !== 'ADMIN') return NextResponse.json({ error: 'Only an admin can add a proposal to the sales funnel from Claude.' }, { status: 403 });
    userId = a.user.id;
  } else {
    const f = await requireFinance('sales');
    if (f.error) return f.error;
    userId = f.user.id;
  }
  const parsed = finalProposalInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const r = await recordFinalProposal(parsed.data, userId);
  await createAuditLog(userId, 'LEAD_FINAL_PROPOSAL', r.leadId, 'Lead');
  return NextResponse.json({ data: r }, { status: r.result === 'created' ? 201 : 200 });
}
