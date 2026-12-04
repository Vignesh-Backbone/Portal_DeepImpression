import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DriveError } from '@/lib/google/drive';
import { ensureClientFolder, folderUrl } from '@/lib/clientDrive';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';

export const maxDuration = 60;

/** POST - make this client's Drive folder (with its standard subfolders). Safe to press again. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  try {
    const folderId = await ensureClientFolder(client.name);
    await prisma.client.update({ where: { id }, data: { driveFolderId: folderId } });
    return NextResponse.json({ data: { folderId, url: folderUrl(folderId) } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof DriveError ? e.message : 'Could not make the Drive folder. Please try again.' }, { status: e instanceof DriveError && e.reason === 'not_configured' ? 503 : 502 });
  }
}
