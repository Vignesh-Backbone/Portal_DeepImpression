import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { failure } from '@/lib/finance/guard';
import { getStore } from '@/lib/finance/store';
import { safeFileName } from '@/lib/fileSafety';
import { FILE_KINDS, PoError, bad, requirePos, view } from '@/lib/flipkartPo/server';
import { attachWaFile } from '@/lib/flipkartPo/whatsapp';

export const maxDuration = 60;

const schema = z.discriminatedUnion('action', [
  /** puts the file on a PO; `done` closes it (left open while the GRN it carries is still being saved) */
  z.object({ action: z.literal('attach'), poId: z.string().min(1), kind: z.enum(FILE_KINDS as [string, ...string[]]), invoiceId: z.string().min(1).nullish(), done: z.boolean() }),
  z.object({ action: z.literal('done') }),
  z.object({ action: z.literal('dismiss') }),
]);

/** A file from the WhatsApp group: put it on a PO, or set it aside. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const { id } = await props.params;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const f = await prisma.poWaFile.findUnique({ where: { id } });
  if (!f) return bad('Not found', 404);
  const d = p.data;
  try {
    if (d.action === 'attach') {
      const po = await prisma.flipkartPo.findUnique({ where: { id: d.poId } });
      if (!po) return bad('That PO was not found.', 404);
      if (po.cancelledAt) return bad('This PO is cancelled.');
      return NextResponse.json({ data: view(await attachWaFile(f, po, d.kind as (typeof FILE_KINDS)[number], d.invoiceId ?? null, d.done, user.name)) });
    }
    await prisma.poWaFile.update({ where: { id }, data: { status: d.action === 'done' ? 'DONE' : 'DISMISSED', doneByName: user.name } });
    return NextResponse.json({ data: { id } });
  } catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}

/** Opens the file. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { error } = await requirePos();
  if (error) return error;
  const { id } = await props.params;
  const f = await prisma.poWaFile.findUnique({ where: { id }, select: { fileId: true, fileName: true, mime: true } });
  if (!f?.fileId || !f.mime) return bad('Not found', 404);
  try {
    const body = await getStore().read(f.fileId);
    return new Response(new Uint8Array(body), { headers: {
      'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="${safeFileName(f.fileName ?? 'file')}"`,
    } });
  } catch (e) { return failure(e); }
}
