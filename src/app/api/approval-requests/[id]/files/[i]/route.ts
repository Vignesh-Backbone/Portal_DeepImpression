import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canManageClient, forbidden } from '@/lib/clientAccess';
import { downloadFile } from '@/lib/google/drive';
import { filesOf } from '@/lib/approvalRequestsServer';
import { fileResponse } from '@/lib/approvalFileResponse';

export const maxDuration = 30;

/** GET — one attached file, for the team (admins and the client's account lead). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; i: string }> }) {
  const { id, i } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const r = await prisma.approvalRequest.findUnique({ where: { id }, select: { clientId: true, files: true } });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const client = await prisma.client.findUnique({ where: { id: r.clientId }, select: { accountLeadId: true } });
  if (!client || !canManageClient(user, client)) return forbidden();
  const f = filesOf(r.files)[Number(i)];
  if (!f) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    return fileResponse(await downloadFile(f.driveId), f, req.nextUrl.searchParams.get('download') === '1');
  } catch {
    return NextResponse.json({ error: 'Could not read the file from Google Drive.' }, { status: 502 });
  }
}
