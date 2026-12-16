import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { kindOfMime } from '@/lib/taskMedia';
import { MediaStoreError, storeFor } from '@/lib/mediaStore';

export const maxDuration = 60;

/**
 * GET — a picture or video from a task description. Only people who may see the task get it, and it is sent
 * straight through (never a public link). Understands Range, so a video can be scrubbed.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const row = await prisma.taskMedia.findUnique({ where: { id } });
  if (!row || row.status !== 'READY' || !row.fileId || !kindOfMime(row.mimeType)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const task = await prisma.task.findUnique({
    where: { id: row.taskId },
    select: { deletedAt: true, assigneeId: true, reporterId: true, isPrivate: true, clientId: true, participants: { select: { userId: true } } },
  });
  if (!task || task.deletedAt || !canViewTask(task, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const store = storeFor(row.storeKind);
  if (!store) return NextResponse.json({ error: 'File storage is not available.' }, { status: 503 });

  try {
    const upstream = await store.open(row.fileId, req.headers.get('range'));
    const headers = new Headers({
      'Content-Type': row.mimeType,
      'Content-Disposition': `inline; filename="${row.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'file'}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
      'Accept-Ranges': 'bytes',
    });
    for (const h of ['content-length', 'content-range']) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    if (e instanceof MediaStoreError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[task media] could not read a file', (e as Error).message);
    return NextResponse.json({ error: 'Could not load this file.' }, { status: 500 });
  }
}
