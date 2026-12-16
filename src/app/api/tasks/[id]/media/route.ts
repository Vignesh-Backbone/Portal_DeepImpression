import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { CHUNK_BYTES, validateStart } from '@/lib/taskMedia';
import { MediaStoreError, NO_STORAGE_MESSAGE, getMediaStore } from '@/lib/mediaStore';

export const maxDuration = 60;

/**
 * POST — start adding a picture or video to a task's description. Checks the type and size, opens an upload in the
 * company Drive and returns the id to send the pieces to (PUT /api/tasks/<id>/media/<mediaId>?start=<byte>).
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const v = validateStart(await req.json().catch(() => ({})));
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });

  const task = await prisma.task.findUnique({
    where: { id },
    select: { id: true, deletedAt: true, status: true, assigneeId: true, reporterId: true, isPrivate: true, clientId: true, participants: { select: { userId: true } } },
  });
  if (!task || task.deletedAt || !canViewTask(task, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (task.status === 'CLOSED') return NextResponse.json({ error: 'This task is closed.' }, { status: 400 });

  const store = await getMediaStore();
  if (!store) return NextResponse.json({ error: NO_STORAGE_MESSAGE }, { status: 503 });

  try {
    const session = await store.begin({ name: v.name, mimeType: v.mimeType, size: v.size });
    const row = await prisma.taskMedia.create({
      data: { taskId: id, uploaderId: user.id, name: v.name, mimeType: v.mimeType, size: v.size, storeKind: store.kind, session },
      select: { id: true },
    });
    return NextResponse.json({ data: { id: row.id, kind: v.kind, chunkBytes: CHUNK_BYTES } }, { status: 201 });
  } catch (e) {
    if (e instanceof MediaStoreError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[task media] could not start an upload', (e as Error).message);
    return NextResponse.json({ error: 'Could not start the upload. Please try again.' }, { status: 500 });
  }
}
