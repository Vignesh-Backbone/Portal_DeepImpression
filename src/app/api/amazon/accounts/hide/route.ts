import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { setAccountsHidden } from '@/lib/amazon/accounts';

const schema = z.object({ ids: z.array(z.string().min(1)).min(1).max(100), hidden: z.boolean() });

// ── POST - take ad accounts Backbone does not work on off the list, or bring them back (admin) ──
// They stay hidden when "Find ad accounts" runs again. Nothing changes on Amazon. Tracked accounts are refused.

export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send { ids: [...], hidden: true|false }' }, { status: 400 });
  try {
    const r = await setAccountsHidden(parsed.data.ids, parsed.data.hidden);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 409 });
    await Promise.all(r.changed.map((a) => createAuditLog(user.id, parsed.data.hidden ? 'AMAZON_ACCOUNT_HIDDEN' : 'AMAZON_ACCOUNT_SHOWN', a.id, 'AmazonAdAccount')));
    return NextResponse.json({ data: { hidden: parsed.data.hidden, accounts: r.changed } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
