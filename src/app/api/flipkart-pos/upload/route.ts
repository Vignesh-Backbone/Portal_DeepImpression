import { NextRequest, NextResponse } from 'next/server';
import { failure } from '@/lib/finance/guard';
import { sniffFile } from '@/lib/fileSafety';
import { addUploadedPos } from '@/lib/flipkartPo/mail';
import { PoError, bad, requirePos, view } from '@/lib/flipkartPo/server';

export const maxDuration = 60;

const MAX_FILES = 5, MAX_BYTES = 10 * 1024 * 1024;

/**
 * "Upload PO": the team drops the marketplace's PO files (PDF or Excel) and Desk reads the PO number, dates, value and
 * products from them. Each PO is added to be checked, with its file; nothing is typed in.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const form = await req.formData().catch(() => null);
  const picked = (form?.getAll('file') ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!picked.length) return bad('Choose the PO file.');
  if (picked.length > MAX_FILES) return bad(`Upload up to ${MAX_FILES} files at a time.`);
  if (picked.some((f) => f.size > MAX_BYTES)) return bad('Files must be under 10 MB.');
  const files = await Promise.all(picked.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
  if (files.some((f) => !['pdf', 'zip', 'ole'].includes(sniffFile(f.data) ?? '') && !/\.csv$/i.test(f.name))) return bad('Upload the PO as a PDF or an Excel file.');
  const clientId = String(form?.get('clientId') ?? '') || null;
  try {
    const data = await addUploadedPos(files, user, clientId);
    if (!data.added.length && !data.known.length) return bad('No Blinkit, Flipkart Minutes or First Club PO was found in the file. Check it is the PO itself, or add the PO by hand.', 422);
    return NextResponse.json({ data: { ...data, added: data.added.map(view) } });
  } catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}
