import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { leadScope } from '@/lib/finance/scope';
import { leadCreate } from '@/lib/finance/schemas';
import { summarize } from '@/lib/finance/funnel';
import { createAuditLog } from '@/lib/audit';

/** All leads, newest activity first, with the funnel summary. */
export async function GET() {
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const leads = await prisma.lead.findMany({ where: leadScope(user), orderBy: { updatedAt: 'desc' }, take: 1000 });
  return NextResponse.json({ data: { leads, summary: summarize(leads) } });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  const parsed = leadCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });

  const d = parsed.data;
  const lead = await prisma.lead.create({
    data: {
      name: d.name, company: d.company, phone: d.phone, email: d.email, source: d.source, stage: d.stage,
      valueInr: d.valueInr ?? null, nextFollowUp: d.nextFollowUp ?? null, notes: d.notes, ownerId: user.isAdmin ? (d.ownerId ?? user.id) : user.id,
      createdById: user.id, wonAt: d.stage === 'WON' ? new Date() : null,
    },
  });
  await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'STAGE', text: `Added as ${d.stage}`, createdById: user.id } });
  await createAuditLog(user.id, 'LEAD_CREATED', lead.id, 'Lead');
  return NextResponse.json({ data: lead }, { status: 201 });
}
