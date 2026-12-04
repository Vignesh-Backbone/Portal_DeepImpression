import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { canSeeLead } from '@/lib/finance/scope';
import { activityCreate } from '@/lib/finance/schemas';

/** Log a call, meeting, email or note on a lead (and optionally set the next follow-up date). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const parsed = activityCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the note.' }, { status: 400 });

  const lead = await prisma.lead.findUnique({ where: { id }, select: { id: true, nextFollowUp: true, createdById: true, ownerId: true } });
  if (!lead || !canSeeLead(user, lead)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const act = await prisma.leadActivity.create({ data: { leadId: id, kind: parsed.data.kind, text: parsed.data.text, createdById: user.id } });
  if (parsed.data.nextFollowUp !== undefined) {
    await prisma.lead.update({ where: { id }, data: { nextFollowUp: parsed.data.nextFollowUp, followUpRemindedFor: null } });
  } else {
    await prisma.lead.update({ where: { id }, data: { updatedAt: new Date() } });
  }
  return NextResponse.json({ data: act }, { status: 201 });
}
