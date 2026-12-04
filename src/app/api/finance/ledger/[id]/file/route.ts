import { NextRequest, NextResponse } from 'next/server';
import { requireFinance } from '@/lib/financeAccess';
import { entryOwnsFile } from '@/lib/finance/ledger';
import { getStore } from '@/lib/finance/store';
import { failure, storeProblem } from '@/lib/finance/guard';
import { safeFileName } from '@/lib/fileSafety';

/** Opens one of an entry's receipts (only files that belong to that entry can be asked for). */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const fileId = req.nextUrl.searchParams.get('fileId') ?? '';
  const owned = await entryOwnsFile(id, fileId);
  if (!owned) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const body = await getStore().read(fileId);
    const inline = owned.mime === 'application/pdf' || owned.mime.startsWith('image/');
    return new Response(new Uint8Array(body), {
      headers: {
        'Content-Type': owned.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeFileName(owned.name)}"`,
      },
    });
  } catch (e) { return failure(e); }
}
