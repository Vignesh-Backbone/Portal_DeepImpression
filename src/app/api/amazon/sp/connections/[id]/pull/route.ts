import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { queueManual, runSpWorker } from '@/lib/amazon/sp/pull/jobs';

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

// ── POST - "Pull now": line up this account's reports and make a first pass at Amazon (admin) ──
// Amazon builds reports in the background, so the rows arrive over the next half-hourly runs.
export async function POST(_req: NextRequest, { params }: Ctx) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const { id } = await params;
    const conn = await prisma.amazonSellerConnection.findUnique({ where: { id } });
    if (!conn) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const queued = await queueManual(conn);
    const worker = await runSpWorker(40_000);
    await createAuditLog(user.id, 'AMAZON_SELLER_PULL', id, 'AmazonSellerConnection', { reports: { before: null, after: String(queued) } });
    return NextResponse.json({ data: { queued, ...worker } });
  } catch (e) {
    console.error('amazon-sp pull', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
