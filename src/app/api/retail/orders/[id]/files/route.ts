import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, requireRetail, RetailError } from '@/lib/retail/access';
import { arr, json, saveOrderFile, type FileRef } from '@/lib/retail/server';
import { getStore } from '@/lib/finance/store';
import { failure } from '@/lib/finance/guard';
import { safeFileName } from '@/lib/fileSafety';

/** Attaches a document (PO, invoice, e-way bill, GRN, payment advice...) to an order. Saved on Drive. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireRetail();
  if (error) return error;
  if (user.viewingAs) return bad('Not while viewing as someone else.', 403);
  const { id } = await props.params;
  const order = await prisma.retailOrder.findUnique({ where: { id } });
  if (!order) return bad('Not found', 404);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file'), kind = String(form?.get('kind') ?? '');
  if (!(file instanceof File)) return bad('Choose a file.');
  try {
    const ref = await saveOrderFile(order, kind, file, user.name);
    const data = await prisma.retailOrder.update({ where: { id }, data: { files: json([...arr<FileRef>(order.files), ref]) } });
    return NextResponse.json({ data });
  } catch (e) {
    if (e instanceof RetailError) return bad(e.message);
    return failure(e);
  }
}

/** Opens one of the order's documents (only files that belong to it). */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { error } = await requireRetail();
  if (error) return error;
  const { id } = await props.params;
  const order = await prisma.retailOrder.findUnique({ where: { id }, select: { files: true } });
  const f = arr<FileRef>(order?.files).find((x) => x.fileId === req.nextUrl.searchParams.get('fileId'));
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
