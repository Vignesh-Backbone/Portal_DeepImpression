import { NextRequest, NextResponse } from 'next/server';
import { requireWms } from '@/lib/wms/access';
import { buildPool } from '@/lib/wms/pool';
import { readBook } from '@/lib/wms/poolSheet';
import { fail, serveDocument } from '@/lib/wms/poolAccess';

export const dynamic = 'force-dynamic';

/** A shipment's plan, invoice, e-way bill or GRN copy, for warehouse staff. */
export async function GET(req: NextRequest) {
  const { error } = await requireWms();
  if (error) return error;
  try {
    const book = await readBook();
    if (!book) return NextResponse.json({ error: 'Not set up.' }, { status: 404 });
    return serveDocument(buildPool(book), req.nextUrl.searchParams.get('no') ?? '', req.nextUrl.searchParams.get('kind') ?? '');
  } catch (e) { return fail(e); }
}
