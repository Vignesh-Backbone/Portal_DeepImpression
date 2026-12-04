import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { withdrawLeaveChange } from '@/lib/wfhService';

/** DELETE - withdraw my own change request while it is still waiting. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const r = await withdrawLeaveChange(user.id, id);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ data: r.data });
}
