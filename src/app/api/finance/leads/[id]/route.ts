import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { canSeeLead } from '@/lib/finance/scope';
import { leadUpdate } from '@/lib/finance/schemas';
import { stageLabel } from '@/lib/finance/funnel';
import { createAuditLog } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const lead = await prisma.lead.findUnique({ where: { id }, include: { activities: { orderBy: { createdAt: 'desc' }, take: 100 } } });
  if (!lead || !canSeeLead(user, lead)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ data: lead });
}

export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const parsed = leadUpdate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });

  const before = await prisma.lead.findUnique({ where: { id } });
  if (!before || !canSeeLead(user, before)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const d = parsed.data;
  const stageChanged = d.stage !== undefined && d.stage !== before.stage;
  const data: Record<string, unknown> = { ...d };
  if (!user.isAdmin) delete data.ownerId; // only an admin can hand a lead to someone else
  if (d.valueInr !== undefined && d.valueInr !== before.valueInr) data.valueFromDeck = false; // a value set by hand: newer decks never overwrite it
  if (d.nextFollowUp !== undefined && d.nextFollowUp !== before.nextFollowUp) data.followUpRemindedFor = null; // a new date gets its own reminder
  if (stageChanged) {
    data.stageChangedAt = new Date();
    data.wonAt = d.stage === 'WON' ? new Date() : null;
    if (d.stage !== 'LOST') data.lostReason = null;
    if (d.stage === 'WON' || d.stage === 'LOST') data.nextFollowUp = null; // nothing left to follow up
  }
  const updated = await prisma.lead.update({ where: { id }, data });
  if (stageChanged) {
    await prisma.leadActivity.create({
      data: { leadId: id, kind: 'STAGE', text: `${stageLabel(before.stage)} → ${stageLabel(d.stage as string)}${d.stage === 'LOST' && d.lostReason ? ` (${d.lostReason})` : ''}`, createdById: user.id },
    });
  }
  return NextResponse.json({ data: updated });
}

export async function DELETE(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const lead = await prisma.lead.findUnique({ where: { id }, select: { id: true, name: true, createdById: true, ownerId: true } });
  if (!lead || !canSeeLead(user, lead)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.lead.delete({ where: { id } }); // its activity log goes with it
  await createAuditLog(user.id, 'LEAD_DELETED', id, 'Lead', { Lead: { before: lead.name, after: null } });
  return NextResponse.json({ data: { ok: true } });
}
