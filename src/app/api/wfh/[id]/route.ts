import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { cancelWfh } from '@/lib/wfhService';

/** DELETE - withdraw my own request (or give back approved days that have not come yet). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const r = await cancelWfh(user.id, id);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ data: r.data });
}
