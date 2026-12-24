import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { failure } from '@/lib/finance/guard';
import { getStore } from '@/lib/finance/store';
import { safeFileName } from '@/lib/fileSafety';
import { arr, json } from '@/lib/retail/server';
import { FILE_KINDS, PoError, bad, changePo, invoicesOf, requirePos, savePoFile, view, type PoFile } from '@/lib/flipkartPo/server';

export const maxDuration = 60;

/** Attaches a document (the PO, an invoice copy, a payment advice) to a PO, or to one of its invoices (invoiceId). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const { id } = await props.params;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file'), kind = String(form?.get('kind') ?? '') as PoFile['kind'];
  if (!(file instanceof File)) return bad('Choose a file.');
  if (!FILE_KINDS.includes(kind)) return bad('Unknown document type.');
  const po = await prisma.flipkartPo.findUnique({ where: { id } });
  if (!po) return bad('Not found', 404);
  try {
    const inv = String(form?.get('invoiceId') ?? '');
    if (inv && !invoicesOf(po).some((i) => i.id === inv)) return bad('That invoice was not found.', 404);
    const saved = { ...(await savePoFile(po, kind, file.name, Buffer.from(await file.arrayBuffer()), user.name)), ...(inv ? { inv } : {}) };
    return NextResponse.json({ data: view(await changePo(po, { files: json([...arr<PoFile>(po.files), saved]) }, user.name, `File added: ${saved.name}`)) });
  } catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}

/** Opens one of the PO's documents (only files that belong to it). */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { error } = await requirePos();
  if (error) return error;
  const { id } = await props.params;
  const po = await prisma.flipkartPo.findUnique({ where: { id }, select: { files: true } });
  const f = arr<PoFile>(po?.files).find((x) => x.fileId === req.nextUrl.searchParams.get('fileId'));
  if (!f) return bad('Not found', 404);
  try {
    const body = await getStore().read(f.fileId);
    const inline = f.mime === 'application/pdf' || f.mime.startsWith('image/');
    return new Response(new Uint8Array(body), { headers: {
      'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeFileName(f.name)}"`,
    } });
  } catch (e) { return failure(e); }
}
