import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { loadCaseMail } from '@/lib/google/gmail';
import { json } from '@/lib/retail/server';
import { AFAQ, PLATFORMS, cleanPoNo, poLink } from '@/lib/flipkartPo/rules';
import { PoError, bad, linkClient, logLine, poSettings, requirePos, tell, view } from '@/lib/flipkartPo/server';
import { poFields } from '@/lib/flipkartPo/schemas';
import { waView } from '@/lib/flipkartPo/whatsapp';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { error } = await requirePos();
  if (error) return error;
  const [pos, settings, clients, mail, inbox] = await Promise.all([
    prisma.flipkartPo.findMany({ orderBy: { poDate: 'desc' }, take: 2000 }), poSettings(),
    prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }), loadCaseMail(),
    // files from the WhatsApp group still to be put on a PO (the newest 60)
    prisma.poWaFile.findMany({ where: { status: 'NEW' }, orderBy: { sentAt: 'desc' }, take: 60 }),
  ]);
  return NextResponse.json({ data: { pos: pos.map(view), settings, brands: [...new Set([...pos.map((p) => p.brandName), ...clients.map((c) => c.name)])], clients, mail: { connected: !!mail.refreshToken, last: mail.lastPoScan ?? null }, inbox: inbox.map(waView) } });
}

const schema = poFields.extend({ deliveryDate: poFields.shape.expiryDate });

/** A PO typed in by the team. */
export async function POST(req: NextRequest) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const d = p.data, poNo = cleanPoNo(d.poNo), platform = d.platform ?? 'FLIPKART';
  if (await prisma.flipkartPo.findUnique({ where: { poNo }, select: { id: true } })) return bad(`PO ${poNo} is already in the tracker.`, 409);
  let clientId: string | null;
  try { clientId = await linkClient(d.brandName, d.clientId); } catch (e) { if (e instanceof PoError) return bad(e.message, e.status); throw e; }
  const po = await prisma.flipkartPo.create({ data: {
    ...d, platform, paymentDays: d.paymentDays ?? PLATFORMS[platform].days, poNo, clientId, lines: json(d.lines ?? []), deliveryDate: d.deliveryDate ?? null, log: json([logLine(user.name, 'PO added')]), createdByName: user.name,
  } });
  if (!po.deliveryDate) await tell([AFAQ], `New ${PLATFORMS[platform].short} PO ${poNo}`, `${po.brandName}. Fill in the delivery date.`, poLink(po), true, user.id);
  return NextResponse.json({ data: view(po) }, { status: 201 });
}
