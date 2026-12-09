import { NextRequest, NextResponse } from 'next/server';
import { buildPool, forPlatforms } from '@/lib/wms/pool';
import { readBook } from '@/lib/wms/poolSheet';
import { fail, poolViewer, serveDocument } from '@/lib/wms/poolAccess';

export const dynamic = 'force-dynamic';

/** A document of one of the POC's own shipments. */
export async function GET(req: NextRequest) {
  const v = await poolViewer(req.nextUrl.searchParams.get('as'));
  if (!v.viewer) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  try {
    const book = await readBook();
    if (!book) return NextResponse.json({ error: 'Not set up.' }, { status: 404 });
    return serveDocument(forPlatforms(buildPool(book), v.platforms), req.nextUrl.searchParams.get('no') ?? '', req.nextUrl.searchParams.get('kind') ?? '');
  } catch (e) { return fail(e); }
}
