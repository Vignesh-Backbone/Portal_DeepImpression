import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { listChanges, previewChange } from '@/lib/amazon/changes/service';
import { changeError } from '@/lib/amazon/changes/http';

// GET  - the change log of the accounts you may see (?accountId, ?clientId, ?status, ?limit)
// POST - preview a change: { accountId, reason?, change: { type, items } }. Nothing reaches Amazon until it is applied.

export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const sp = req.nextUrl.searchParams;
  try {
    return NextResponse.json({ data: await listChanges(user, { accountId: sp.get('accountId'), clientId: sp.get('clientId'), status: sp.get('status'), limit: Number(sp.get('limit')) || undefined }) });
  } catch (e) { return changeError(e, 'changes list'); }
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  try {
    return NextResponse.json({ data: await previewChange(user, await req.json().catch(() => null)) });
  } catch (e) { return changeError(e, 'change preview'); }
}
