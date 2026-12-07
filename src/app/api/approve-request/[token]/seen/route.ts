import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { findRequestByToken } from '@/lib/approvalRequestsServer';

/**
 * POST — the page was opened in a browser. Called from the page's script, so link previews (WhatsApp, Gmail)
 * that only fetch the HTML don't count as the client opening it.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findRequestByToken(token);
  if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { req: r } = found;
  await prisma.approvalRequest.update({ where: { id: r.id }, data: { viewCount: { increment: 1 }, ...(r.firstViewedAt ? {} : { firstViewedAt: new Date() }) } });
  return NextResponse.json({ data: { ok: true } });
}
