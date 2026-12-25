import { NextRequest, NextResponse } from 'next/server';
import { takePiece } from '@/lib/clientReports/server';
import { PIECE_MAX, TOKEN_RE } from '@/lib/clientReports/rules';

export const maxDuration = 60;

/**
 * PUT ?part=1 - the bytes of one file (or one part of it), exactly as they are. The address is the permission: it is
 * random, belongs to one file of one draft, and stops working after a few minutes or once the upload is finished.
 */
export async function PUT(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'This upload address is not valid.' }, { status: 404 });
  if (Number(req.headers.get('content-length') ?? 0) > PIECE_MAX) return NextResponse.json({ error: `One request can carry at most ${PIECE_MAX} bytes. Send larger files in parts.` }, { status: 413 });
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length === 0 || body.length > PIECE_MAX) return NextResponse.json({ error: body.length ? `One request can carry at most ${PIECE_MAX} bytes.` : 'The request had no file in it.' }, { status: body.length ? 413 : 400 });
  const r = await takePiece(token, Number(req.nextUrl.searchParams.get('part') ?? '1'), body);
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}
