import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireFinance } from '@/lib/financeAccess';
import { acceptSuggestion, dismissSuggestion } from '@/lib/finance/salesSignalsServer';
import { createAuditLog } from '@/lib/audit';

const body = z.object({
  action: z.enum(['add', 'dismiss']),
  brand: z.string().trim().min(1).max(120).optional(),
  stage: z.enum(['NEW', 'CONTACTED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON']).optional(),
});

/** POST: an admin adds a suggested brand to the funnel (name and stage may be corrected) or dismisses it. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  if (!user.isAdmin) return NextResponse.json({ error: 'Only an admin can do this.' }, { status: 403 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  if (p.data.action === 'dismiss') {
    if (!(await dismissSuggestion(id, user.id))) return NextResponse.json({ error: 'This suggestion was already handled.' }, { status: 409 });
    await createAuditLog(user.id, 'SALES_SUGGESTION_DISMISSED', id, 'SalesSuggestion');
    return NextResponse.json({ data: { dismissed: true } });
  }
  const r = await acceptSuggestion(id, user.id, { brand: p.data.brand, stage: p.data.stage });
  if (!r) return NextResponse.json({ error: 'This suggestion was already handled.' }, { status: 409 });
  await createAuditLog(user.id, 'SALES_SUGGESTION_ADDED', r.leadId, 'Lead');
  return NextResponse.json({ data: r });
}
