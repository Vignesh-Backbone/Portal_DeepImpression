import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { disconnect } from '@/lib/amazon/connection';

// ── DELETE - forget Backbone's Amazon Ads login (admin) ───────────────────────
// Accounts, links and stored data stay; syncing pauses until Amazon Ads is connected again.

export async function DELETE() {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const removed = await disconnect();
    if (removed) await createAuditLog(user.id, 'AMAZON_ADS_DISCONNECTED', 'amazon', 'AmazonConnection');
    return NextResponse.json({ success: true, removed });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
