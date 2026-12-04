import type { MediaKind } from '@/lib/taskMedia';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends one picture or video to a task, in pieces of up to 3 MB (a single request cannot carry a whole video).
 * Pieces that fail because the connection hiccuped are tried again, and the server tells us where to carry on from.
 * Returns the id used to place it in the description.
 */
export async function uploadTaskMedia(taskId: string, file: File, onProgress?: (percent: number) => void): Promise<{ id: string; kind: MediaKind }> {
  const startRes = await fetch(`/api/tasks/${taskId}/media`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, mimeType: file.type, size: file.size }),
  });
  const started = await startRes.json().catch(() => ({})) as { data?: { id: string; kind: MediaKind; chunkBytes: number }; error?: string };
  if (!startRes.ok || !started.data) throw new Error(started.error ?? 'Could not start the upload.');
  const { id, kind, chunkBytes } = started.data;

  let offset = 0;
  let failures = 0;
  while (offset < file.size) {
    const end = Math.min(offset + chunkBytes, file.size);
    let res: Response;
    try {
      res = await fetch(`/api/tasks/${taskId}/media/${id}?start=${offset}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(offset, end) });
    } catch {
      if (++failures > 3) throw new Error('The connection dropped. Check your internet and try again.');
      await sleep(800 * failures);
      continue;
    }
    const body = await res.json().catch(() => ({})) as { data?: { uploaded: number }; error?: string; uploaded?: number };
    if (res.status === 409 && typeof body.uploaded === 'number' && ++failures <= 3) { offset = body.uploaded; continue; }
    if (!res.ok || !body.data) {
      if (res.status >= 500 && ++failures <= 3) { await sleep(800 * failures); continue; }
      throw new Error(body.error ?? 'The upload failed.');
    }
    offset = body.data.uploaded;
    failures = 0;
    onProgress?.(Math.round((offset / file.size) * 100));
  }
  return { id, kind };
}
