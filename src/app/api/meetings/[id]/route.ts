import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { siteUrl } from '@/lib/env';
import { kindOf, leadActivityText, type MeetingItem } from '@/lib/meetings';
import { meetingAccess } from '@/lib/meetingsServer';

const patchSchema = z.object({
  clientId:   z.string().trim().max(40).nullable().optional(),
  leadId:     z.string().trim().max(40).nullable().optional(),
  showClient: z.boolean().optional(),
});

/**
 * PATCH — put a meeting under another client or sales lead (or make it internal), or show/hide it on the client
 * dashboard. Admins and Operations; the account lead of the client it is under or moves to; Sales Funnel people for
 * meetings that are not a client's.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const m = await prisma.meeting.findUnique({ where: { id } });
  if (!m) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const access = await meetingAccess(user);
  const clientId = parsed.data.clientId !== undefined ? parsed.data.clientId : m.clientId;
  const leadId = clientId ? null : parsed.data.leadId !== undefined ? parsed.data.leadId : m.leadId;
  const leads = await prisma.client.findMany({ where: { id: { in: [m.clientId, clientId].filter((x): x is string => !!x) } }, select: { id: true, accountLeadId: true } });
  const isKam = leads.some((c) => c.accountLeadId === user.id);
  const allowed = access.all || isKam || (!m.clientId && !clientId && access.prospects);
  if (!allowed) return NextResponse.json({ error: 'Only an admin, Operations, the account lead or the Sales Funnel team can change this.' }, { status: 403 });
  if (clientId && !(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return NextResponse.json({ error: 'Client not found' }, { status: 400 });
  if (leadId && !(await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) return NextResponse.json({ error: 'Lead not found' }, { status: 400 });

  const updated = await prisma.meeting.update({ where: { id }, data: { clientId, leadId, kind: kindOf(clientId, leadId), manual: true, ...(parsed.data.showClient !== undefined ? { showClient: parsed.data.showClient } : {}) } });
  // newly under a lead: log it in the Sales Funnel once
  if (leadId && leadId !== m.leadId) {
    const ref = `meeting:${m.sourceId}`.slice(0, 300);
    if (!(await prisma.leadActivity.findFirst({ where: { leadId, ref }, select: { id: true } }))) {
      await prisma.leadActivity.create({ data: { leadId, ref, kind: 'MEETING', createdById: user.id, text: leadActivityText({ title: m.title, summary: m.summary, items: (m.items as unknown as MeetingItem[]) ?? [], link: m.link }, `${siteUrl()}/meetings?open=${m.id}`) } });
    }
  }
  return NextResponse.json({ data: { id: updated.id, kind: updated.kind, clientId: updated.clientId, leadId: updated.leadId, showClient: updated.showClient } });
}
