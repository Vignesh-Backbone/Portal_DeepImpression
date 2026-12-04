import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { createAuditLog } from '@/lib/audit';

/** A won lead becomes a client in the Client Directory (once). */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireFinance('sales');
  if (error) return error;
  if (!user.isAdmin) return NextResponse.json({ error: 'Only an admin can add a client to the Client Directory.' }, { status: 403 });

  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (lead.stage !== 'WON') return NextResponse.json({ error: 'Only a won lead can become a client.' }, { status: 400 });
  if (lead.clientId) return NextResponse.json({ error: 'This lead is already a client.' }, { status: 409 });

  const name = (lead.company || lead.name).trim();
  const exists = await prisma.client.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (exists) return NextResponse.json({ error: `A client called "${name}" already exists.` }, { status: 409 });

  const client = await prisma.client.create({ data: { name } });
  await prisma.lead.update({ where: { id }, data: { clientId: client.id } });
  await prisma.leadActivity.create({ data: { leadId: id, kind: 'STAGE', text: `Added to the Client Directory as "${name}"`, createdById: user.id } });
  await createAuditLog(user.id, 'LEAD_CONVERTED_TO_CLIENT', id, 'Lead');
  return NextResponse.json({ data: { clientId: client.id, name } }, { status: 201 });
}
