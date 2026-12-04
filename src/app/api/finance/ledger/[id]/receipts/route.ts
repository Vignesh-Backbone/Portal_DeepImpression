import { NextRequest, NextResponse } from 'next/server';
import { requireFinance } from '@/lib/financeAccess';
import { addReceipt, removeReceipt, MAX_RECEIPT_BYTES } from '@/lib/finance/ledger';
import { failure, storeProblem } from '@/lib/finance/guard';
import { createAuditLog } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

/** Attach a receipt or bill (PDF, JPG, PNG, WebP up to 8 MB). The file goes to Drive; the database keeps only its id. */
export async function POST(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file to attach.' }, { status: 400 });
  if (file.size > MAX_RECEIPT_BYTES) return NextResponse.json({ error: 'That file is larger than 8 MB.' }, { status: 400 });
  try {
    const e = await addReceipt(id, { name: file.name, mime: file.type, body: Buffer.from(await file.arrayBuffer()) });
    await createAuditLog(user.id, 'LEDGER_RECEIPT_ADDED', id, 'LedgerEntry');
    return NextResponse.json({ data: e }, { status: 201 });
  } catch (e) { return failure(e); }
}

/** DELETE ?fileId=... removes one receipt (it goes to the Drive bin). */
export async function DELETE(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const fileId = req.nextUrl.searchParams.get('fileId') ?? '';
  try {
    const e = await removeReceipt(id, fileId);
    await createAuditLog(user.id, 'LEDGER_RECEIPT_REMOVED', id, 'LedgerEntry');
    return NextResponse.json({ data: e });
  } catch (err) { return failure(err); }
}
