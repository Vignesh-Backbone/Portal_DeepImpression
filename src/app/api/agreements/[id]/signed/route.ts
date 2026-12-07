import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAgreements } from '@/lib/agreements/access';

export const runtime = 'nodejs';
const MAX = 4 * 1024 * 1024; // the hosting limit for an upload is about 4.5 MB
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

type Ctx = { params: Promise<{ id: string }> };

/** Attach the signed copy; the agreement becomes Signed. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { user, error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file.' }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: 'The file is over 4 MB. Save the PDF smaller and try again.' }, { status: 413 });
  if (!TYPES.includes(file.type)) return NextResponse.json({ error: 'Upload a PDF, Word file or photo (JPG/PNG).' }, { status: 400 });
  const exists = await prisma.agreement.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.agreement.update({
    where: { id },
    data: { signedFile: Buffer.from(await file.arrayBuffer()), signedFileName: file.name.slice(0, 200), signedFileType: file.type, signedAt: new Date(), status: 'SIGNED', updatedByName: user.name },
  });
  return NextResponse.json({ data: { ok: true } });
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const row = await prisma.agreement.findUnique({ where: { id }, select: { signedFile: true, signedFileName: true, signedFileType: true } });
  if (!row?.signedFile) return NextResponse.json({ error: 'No signed copy attached.' }, { status: 404 });
  return new NextResponse(new Uint8Array(row.signedFile), {
    headers: { 'Content-Type': row.signedFileType ?? 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.signedFileName ?? 'signed')}`, 'Cache-Control': 'private, no-store' },
  });
}
