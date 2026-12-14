import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { applyChange } from '@/lib/amazon/changes/service';
import { changeError } from '@/lib/amazon/changes/http';

// POST - apply a previewed Amazon change. Only the client's Amazon approvers.

export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  try {
    return NextResponse.json({ data: await applyChange(user, id) });
  } catch (e) { return changeError(e, 'change apply'); }
}
