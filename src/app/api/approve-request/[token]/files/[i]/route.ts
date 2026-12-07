import { NextRequest, NextResponse } from 'next/server';
import { downloadFile } from '@/lib/google/drive';
import { filesOf, findRequestByToken } from '@/lib/approvalRequestsServer';
import { fileResponse } from '@/lib/approvalFileResponse';

export const maxDuration = 30;

/** GET — an attached file, for whoever holds the link. Not once the team withdrew it, nor 30 days after it expired. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; i: string }> }) {
  const { token, i } = await params;
  const found = await findRequestByToken(token);
  if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { req: r } = found;
  if (r.revokedAt || r.expiresAt.getTime() + 30 * 86_400_000 < Date.now()) return NextResponse.json({ error: 'This link no longer works.' }, { status: 410 });
  const f = filesOf(r.files)[Number(i)];
  if (!f) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    return fileResponse(await downloadFile(f.driveId), f, req.nextUrl.searchParams.get('download') === '1');
  } catch {
    return NextResponse.json({ error: 'The file could not be opened. Please ask the team to resend it.' }, { status: 502 });
  }
}
