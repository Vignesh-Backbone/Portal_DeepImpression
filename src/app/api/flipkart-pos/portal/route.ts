import { NextRequest, NextResponse } from 'next/server';
import { failure } from '@/lib/finance/guard';
import { acceptPortal } from '@/lib/flipkartPo/portalRules';
import { portalFileOk, previewPortal, readPortal, savePortal } from '@/lib/flipkartPo/portal';
import { PoError, bad, requirePos, view } from '@/lib/flipkartPo/server';

export const maxDuration = 120;

const MAX_FILES = 5, MAX_BYTES = 10 * 1024 * 1024;

/**
 * "Upload portal files": the PO list, GRN report or payment advice the team downloaded from the marketplace's portal.
 * Without `found`, Desk reads the files and answers with what it would save, saving nothing. With `found` (that same
 * list, sent back when the person presses Save), it is checked again and saved.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const form = await req.formData().catch(() => null);
  const picked = (form?.getAll('file') ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!picked.length) return bad('Choose the files from the portal.');
  if (picked.length > MAX_FILES) return bad(`Upload up to ${MAX_FILES} files at a time.`);
  if (picked.some((f) => f.size > MAX_BYTES)) return bad('Files must be under 10 MB.');
  const files = await Promise.all(picked.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
  if (!files.every(portalFileOk)) return bad('Upload a PDF, an Excel or CSV file, or a picture.');
  const clientId = String(form?.get('clientId') ?? '') || null, sent = form?.get('found');
  try {
    if (typeof sent === 'string' && sent) {
      let parsed: unknown;
      try { parsed = JSON.parse(sent); } catch { return bad('Read the files again.'); }
      const out = await savePortal(acceptPortal(parsed), files, user, clientId);
      return NextResponse.json({ data: { steps: out.steps, saved: out.saved.map(view) } });
    }
    const found = await readPortal(files);
    if (!found.pos.length && !found.supplies.length && !found.payments.length) return bad('No Blinkit, Flipkart Minutes or First Club PO, invoice, GRN or payment was found in the files.', 422);
    return NextResponse.json({ data: { found, steps: await previewPortal(found, clientId, user.name) } });
  } catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}
