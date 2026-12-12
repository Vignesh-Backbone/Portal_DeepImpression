import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { downloadFile } from '@/lib/google/drive';
import { filesOf } from '@/lib/approvalRequestsServer';
import { fileResponse } from '@/lib/approvalFileResponse';

export const maxDuration = 30;

/** GET — one attached file, for any employee. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; i: string }> }) {
  const { id, i } = await params;
  const { error } = await requireAuth();
  if (error) return error;
  const r = await prisma.approvalRequest.findUnique({ where: { id }, select: { clientId: true, files: true } });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const f = filesOf(r.files)[Number(i)];
  if (!f) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    return fileResponse(await downloadFile(f.driveId), f, req.nextUrl.searchParams.get('download') === '1');
  } catch {
    return NextResponse.json({ error: 'Could not read the file from Google Drive.' }, { status: 502 });
  }
}
