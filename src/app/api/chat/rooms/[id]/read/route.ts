import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { markRead, roomFor } from '@/lib/chatServer';

/** POST /api/chat/rooms/:id/read: mark the room read now. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await roomFor(id, user.id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await markRead(id, user.id);
  return NextResponse.json({ ok: true });
}
