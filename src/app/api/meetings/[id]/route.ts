import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { siteUrl } from '@/lib/env';
import { kindOf, leadActivityText, type MeetingItem } from '@/lib/meetings';
import { canEditMeeting, meetingAccess } from '@/lib/meetingsServer';

const patchSchema = z.object({
  clientId:   z.string().trim().max(40).nullable().optional(),
  leadId:     z.string().trim().max(40).nullable().optional(),
  showClient: z.boolean().optional(),
});

/**
 * PATCH — put a meeting under another client or sales lead (or make it internal), or show/hide it on the client
 * dashboard. Vineeth and Anju; Arun and the brand's account lead for a brand's meeting.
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
  // moving it to a brand you lead, or away from one: Vineeth and Anju, Arun, or that brand's KAM
  if (!canEditMeeting(access, [m.clientId, clientId]) || (m.clientId && !canEditMeeting(access, [m.clientId]))) {
    return NextResponse.json({ error: 'Only Vineeth, Anju, Prejith, Arun or the brand\'s account lead can change this.' }, { status: 403 });
  }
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
