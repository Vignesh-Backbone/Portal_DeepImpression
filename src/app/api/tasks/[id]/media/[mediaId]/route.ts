import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { matchesMedia, validChunk } from '@/lib/taskMedia';
import { MediaStoreError, storeFor } from '@/lib/mediaStore';

export const maxDuration = 60;

/**
 * PUT ?start=<byte offset> — one piece of the file (the raw bytes as the request body, at most 3 MB).
 * Pieces must arrive in order. A wrong offset answers 409 with how many bytes the server really has, so the
 * browser can carry on from there after a hiccup. The first piece is checked against the file's real type.
 */
export async function PUT(req: NextRequest, props: { params: Promise<{ id: string; mediaId: string }> }) {
  const { id, mediaId } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const row = await prisma.taskMedia.findFirst({ where: { id: mediaId, taskId: id, uploaderId: user.id } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (row.status !== 'UPLOADING' || !row.session) return NextResponse.json({ error: 'This upload is already finished.' }, { status: 400 });

  const start = Number(req.nextUrl.searchParams.get('start'));
  if (start !== row.uploaded) return NextResponse.json({ error: 'Out of order', uploaded: row.uploaded }, { status: 409 });

  const chunk = Buffer.from(await req.arrayBuffer());
  if (!validChunk(start, chunk.length, row.size)) return NextResponse.json({ error: 'That piece is the wrong size.' }, { status: 400 });
  if (start === 0 && !matchesMedia(chunk, row.mimeType)) {
    await prisma.taskMedia.delete({ where: { id: row.id } }).catch(() => {});
    return NextResponse.json({ error: 'This file does not look like what it claims to be.' }, { status: 400 });
  }

  const store = storeFor(row.storeKind);
  if (!store) return NextResponse.json({ error: 'File storage is not available.' }, { status: 503 });

  try {
    const r = await store.append(row.session, chunk, start, row.size);
    const uploaded = start + chunk.length;
    // only the request that really moved the upload forward may record it (a duplicate retry changes nothing)
    const moved = await prisma.taskMedia.updateMany({
      where: { id: row.id, uploaded: start },
      data: r.done ? { uploaded, status: 'READY', fileId: r.fileId, session: null } : { uploaded },
    });
    if (moved.count === 0) return NextResponse.json({ error: 'Out of order', uploaded: (await prisma.taskMedia.findUnique({ where: { id: row.id }, select: { uploaded: true } }))?.uploaded ?? 0 }, { status: 409 });
    return NextResponse.json({ data: { done: r.done, uploaded } });
  } catch (e) {
    if (e instanceof MediaStoreError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[task media] a piece failed', (e as Error).message);
    return NextResponse.json({ error: 'The upload hit a problem. Please try again.' }, { status: 500 });
  }
}
