import { NextRequest, NextResponse } from 'next/server';
import { markWonFromAgreement } from '@/lib/finance/leadCaptureServer';
import { prisma } from '@/lib/prisma';
import { requireAgreements } from '@/lib/agreements/access';
import { agreementDataSchema, STATUSES } from '@/lib/agreements/types';
import { buildAgreement, leftovers } from '@/lib/agreements/text';

const LIST_SELECT = {
  id: true, clientName: true, country: true, status: true, version: true, notes: true, signedFileName: true, signedAt: true,
  createdByName: true, updatedByName: true, createdAt: true, updatedAt: true,
} as const;

export async function GET() {
  const { error } = await requireAgreements();
  if (error) return error;
  const data = await prisma.agreement.findMany({ select: LIST_SELECT, orderBy: { updatedAt: 'desc' }, take: 500 });
  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireAgreements();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const parsed = agreementDataSchema.safeParse(body?.data);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form.', issues: parsed.error.issues }, { status: 400 });
  const left = leftovers(buildAgreement(parsed.data));
  if (left.length) return NextResponse.json({ error: `The agreement still contains: ${left.join(', ')}. Fix those fields.` }, { status: 400 });
  const status = STATUSES.includes(body?.status) ? body.status : 'DRAFT';
  const created = await prisma.agreement.create({
    data: { clientName: parsed.data.client.brand || parsed.data.client.legalName, country: parsed.data.country, status, data: parsed.data, notes: typeof body?.notes === 'string' ? body.notes.slice(0, 2000) : null, createdById: user.id, createdByName: user.name },
    select: LIST_SELECT,
  });
  // Creating an agreement closes the brand's deal in the sales funnel as Won.
  await markWonFromAgreement({ agreementId: created.id, brand: parsed.data.client.brand || parsed.data.client.legalName, legalName: parsed.data.client.legalName, email: parsed.data.client.email || null, userId: user.id });
  return NextResponse.json({ data: created }, { status: 201 });
}
