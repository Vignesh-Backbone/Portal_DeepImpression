import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { uploadToS3, deleteFromS3, extractS3Key } from '@/lib/s3';
import { contentMatchesType } from '@/lib/fileSafety';
import { roomFor } from '@/lib/chatServer';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024; // the page shrinks it to a small square first

async function groupOf(id: string, userId: string) {
  const room = await roomFor(id, userId);
  if (!room) return { room: null, error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  if (room.kind !== 'GROUP') return { room: null, error: NextResponse.json({ error: 'Only groups have a photo.' }, { status: 400 }) };
  return { room, error: null };
}

const dropOld = async (url: string | null) => {
  const key = url ? extractS3Key(url) : null;
  if (key) await deleteFromS3(key).catch((e: unknown) => console.warn('[chat photo] old photo not deleted:', e));
};

/** POST /api/chat/rooms/:id/photo (form field "file"): set the group's photo. Any member may change it. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const g = await groupOf(id, user.id);
  if (g.error) return g.error;
  const file = (await req.formData().catch(() => null))?.get('file') as File | null;
  if (!file) return NextResponse.json({ error: 'No file provided.' }, { status: 400 });
  if (!ALLOWED.includes(file.type)) return NextResponse.json({ error: 'Only JPG, PNG or WebP pictures.' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The picture must be under 2 MB.' }, { status: 400 });
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!contentMatchesType(buffer, file.type)) return NextResponse.json({ error: 'That file is not a real picture.' }, { status: 400 });
    const photoUrl = await uploadToS3(`chat-groups/${id}/photo-${Date.now()}.jpg`, buffer, file.type);
    await prisma.chatRoom.update({ where: { id }, data: { photoUrl } });
    await dropOld(g.room.photoUrl);
    return NextResponse.json({ photoUrl });
  } catch (err) {
    console.error('[chat photo POST]', err);
    const msg = err instanceof Error ? err.message : '';
    return NextResponse.json({ error: msg.includes('not configured') || msg.includes('not set') ? 'File storage is not set up.' : 'Upload failed.' }, { status: 500 });
  }
}

/** DELETE /api/chat/rooms/:id/photo: remove the group's photo (a brand group falls back to the brand logo). */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const g = await groupOf(id, user.id);
  if (g.error) return g.error;
  await prisma.chatRoom.update({ where: { id }, data: { photoUrl: null } });
  await dropOld(g.room.photoUrl);
  return NextResponse.json({ ok: true });
}
