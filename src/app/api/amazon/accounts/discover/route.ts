import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { AmazonApiError } from '@/lib/amazon/api';
import { discoverAccounts } from '@/lib/amazon/accounts';

export const maxDuration = 60;

// ── POST - ask Amazon (all three API hosts) which ad accounts this login can see (admin) ──
// New accounts arrive switched off and unlinked; existing ones keep the admin's choices.

export async function POST() {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    return NextResponse.json({ data: await discoverAccounts() });
  } catch (e) {
    if (e instanceof AmazonApiError) return NextResponse.json({ error: e.message, code: e.code ?? 'AMAZON' }, { status: e.code?.startsWith('NOT_') || e.code === 'EXPIRED' ? 409 : 502 });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
