import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { readSheets } from '@/lib/finance/pnl/sheet';
import { parseDayBook, type DayBook } from '@/lib/finance/pnl/daybook';
import { parseBankStatement, type BankStatement } from '@/lib/finance/pnl/bank';
import { readUpload, requirePnl, requireUploader } from '@/lib/finance/pnl/server';
import { resolveAccount } from '@/lib/finance/books/server';
import { accountOf } from '@/lib/finance/books/statement';

/** First sheet that reads cleanly with the given reader. */
function firstThatReads<T>(sheets: ReturnType<typeof readSheets>, read: (rows: (typeof sheets)[number]['rows']) => T): T {
  let err: unknown = new Error('The file is empty.');
  for (const s of sheets) { try { return read(s.rows); } catch (e) { err = e; } }
  throw err;
}

/**
 * Weekly upload. kind=TALLY: a Tally Day Book; replaces every voucher in the dates it covers.
 * kind=BANK (+ account): a bank statement; replaces that account's lines in the dates it covers.
 * So uploading an overlapping or corrected file never double counts.
 * Open to admins, and to the people ticked for that kind of weekly upload on their profile.
 */
export async function POST(req: Request) {
  const { user, error } = await requireUploader();
  if (error) return error;
  const up = await readUpload(req);
  if ('error' in up) return up.error;
  const kind = String(up.form.get('kind') ?? '');
  let account = String(up.form.get('account') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (kind !== 'TALLY' && kind !== 'BANK') return NextResponse.json({ error: 'Say whether this is a Tally Day Book or a bank statement.' }, { status: 400 });
  if (!user.kinds.includes(kind)) return NextResponse.json({ error: `You are not set up to upload ${kind === 'TALLY' ? 'the Tally Day Book' : 'bank statements'}. Ask an admin.` }, { status: 403 });
  if (kind === 'BANK' && !account) return NextResponse.json({ error: 'Name the bank account this statement is for, e.g. "HDFC Current".' }, { status: 400 });

  let sheets: ReturnType<typeof readSheets>;
  try { sheets = readSheets(up.bytes); } catch { return NextResponse.json({ error: 'That file could not be opened as a spreadsheet.' }, { status: 400 }); }

  try {
    if (kind === 'TALLY') {
      const d: DayBook = firstThatReads(sheets, parseDayBook);
      const upload = await prisma.finUpload.create({ data: { kind, fileName: up.name, rows: d.vouchers.length, from: d.from, to: d.to, uploadedById: user.id, uploadedByName: user.name } });
      const [del] = await prisma.$transaction([
        prisma.tallyVoucher.deleteMany({ where: { date: { gte: d.from, lte: d.to } } }),
        prisma.tallyVoucher.createMany({ data: d.vouchers.map((v) => ({ ...v, uploadId: upload.id })) }),
      ]);
      await prisma.finUpload.update({ where: { id: upload.id }, data: { replaced: del.count } });
      await createAuditLog(user.id, 'PNL_TALLY_UPLOADED', upload.id, 'FinUpload', { Vouchers: { before: del.count, after: d.vouchers.length } });
      return NextResponse.json({ data: { rows: d.vouchers.length, replaced: del.count, from: d.from, to: d.to, skipped: d.skipped } });
    }
    const s: BankStatement = firstThatReads(sheets, parseBankStatement);
    // the same account under another name is still the same account: go by the lines, not by what was typed
    const named = sheets.map((sh) => accountOf(sh.rows)).find(Boolean) ?? null;
    account = (await resolveAccount(s, named, account)) ?? account;
    const upload = await prisma.finUpload.create({ data: { kind, account, fileName: up.name, rows: s.txns.length, from: s.from, to: s.to, uploadedById: user.id, uploadedByName: user.name } });
    const [del] = await prisma.$transaction([
      prisma.bankTxn.deleteMany({ where: { account, date: { gte: s.from, lte: s.to } } }),
      prisma.bankTxn.createMany({ data: s.txns.map((t) => ({ ...t, account, uploadId: upload.id })) }),
    ]);
    await prisma.finUpload.update({ where: { id: upload.id }, data: { replaced: del.count } });
    await createAuditLog(user.id, 'PNL_BANK_UPLOADED', upload.id, 'FinUpload', { [account]: { before: del.count, after: s.txns.length } });
    return NextResponse.json({ data: { rows: s.txns.length, replaced: del.count, from: s.from, to: s.to, closing: s.closing } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read that file.' }, { status: 400 });
  }
}

/** Takes back an upload: removes the rows it added (?id=). Rows it replaced are not restored; upload the earlier file again for those. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requirePnl();
  if (error) return error;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const upload = await prisma.finUpload.findUnique({ where: { id } });
  if (!upload) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (upload.kind === 'PLAN') return NextResponse.json({ error: 'A plan import cannot be taken back here. Import the workbook again instead.' }, { status: 400 });
  const del = upload.kind === 'TALLY'
    ? await prisma.tallyVoucher.deleteMany({ where: { uploadId: id } })
    : await prisma.bankTxn.deleteMany({ where: { uploadId: id } });
  await prisma.finUpload.delete({ where: { id } });
  await createAuditLog(user.id, 'PNL_UPLOAD_REMOVED', id, 'FinUpload', { [upload.fileName]: { before: del.count, after: 0 } });
  return NextResponse.json({ data: { removed: del.count } });
}
