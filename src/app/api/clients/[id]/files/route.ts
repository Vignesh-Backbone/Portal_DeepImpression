import { NextResponse } from 'next/server';
import { DriveError } from '@/lib/google/drive';
import { folderUrl, listClientFiles } from '@/lib/clientDrive';
import { loadClient } from '@/lib/clientAccess';

export const maxDuration = 30;

/** GET - the newest files in the client's Drive folder. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { client, error } = await loadClient(id);
  if (error) return error;
  if (!client.driveFolderId) return NextResponse.json({ data: { hasFolder: false, url: null, files: [], folders: [] } });
  try {
    const { files, folders } = await listClientFiles(client.driveFolderId);
    return NextResponse.json({ data: { hasFolder: true, url: folderUrl(client.driveFolderId), files, folders } });
  } catch (e) {
    // the folder link still works for people who have access, even when listing fails
    return NextResponse.json({ data: { hasFolder: true, url: folderUrl(client.driveFolderId), files: [], folders: [], problem: e instanceof DriveError ? e.message : 'Could not read the folder just now.' } });
  }
}
