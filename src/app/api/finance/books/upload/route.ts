import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getStore } from '@/lib/finance/store';
import { readUpload } from '@/lib/finance/pnl/server';
import { NeedsAnswer, removeUpload, requireUploader, takeUpload, uploadRow } from '@/lib/finance/books/server';

/**
 * Upload a bank statement, a Razorpay salary register or a Tally Day Book. The Desk tells which it is from the file.
 * Optional form fields: month (yyyy-MM, for a salary register) and account (a name for the bank account).
 * When the file does not say which month or account it is, the reply is 422 with `need`, and the page asks.
 */
export async function POST(req: Request) {
  const { user, error } = await requireUploader();
  if (error) return error;
  const up = await readUpload(req);
  if ('error' in up) return up.error;
  try {
    const data = await takeUpload(user, { name: up.name, bytes: up.bytes }, { month: String(up.form.get('month') ?? ''), account: String(up.form.get('account') ?? '') });
    return NextResponse.json({ data });
  } catch (e) {
    if (e instanceof NeedsAnswer) return NextResponse.json({ error: e.message, need: e.need }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read that file.' }, { status: 400 });
  }
}

/** The file as it was uploaded (?id=), or with ?mine=1 the list of what I uploaded. Someone with "upload only" reaches only their own files. */
export async function GET(req: NextRequest) {
  const { user, full, error } = await requireUploader();
  if (error) return error;
  if (req.nextUrl.searchParams.get('mine')) {
    const [uploads, accounts] = await Promise.all([
      prisma.finUpload.findMany({ where: { uploadedById: user.id, kind: { in: ['BANK', 'TALLY', 'PAYROLL'] } }, orderBy: { createdAt: 'desc' }, take: 60 }),
      prisma.bankTxn.findMany({ distinct: ['account'], select: { account: true } }),
    ]);
    return NextResponse.json({ data: { uploads: uploads.map(uploadRow), accounts: accounts.map((a) => ({ account: a.account })) } });
  }
  const upload = await prisma.finUpload.findUnique({ where: { id: req.nextUrl.searchParams.get('id') ?? '' } });
  if (upload && !full && upload.uploadedById !== user.id) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!upload?.fileId) return NextResponse.json({ error: 'That file was not kept.' }, { status: 404 });
  try {
    const body = await getStore().read(upload.fileId);
    return new NextResponse(new Uint8Array(body), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${upload.fileName.replace(/[^\w .()-]+/g, '_')}"`, 'Cache-Control': 'private, no-store' } });
  } catch { return NextResponse.json({ error: 'The file could not be fetched from Google Drive.' }, { status: 502 }); }
}

/** Takes back an upload (?id=): removes the rows it added. */
export async function DELETE(req: NextRequest) {
  const { user, full, error } = await requireUploader();
  if (error) return error;
  const done = await removeUpload(user, req.nextUrl.searchParams.get('id') ?? '', !full);
  return done ? NextResponse.json({ data: done }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
