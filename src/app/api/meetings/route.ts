import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { canSeeMeeting, meetingAccess, withTaskStates } from '@/lib/meetingsServer';

/** GET ?client=&kind= — the latest meetings this person may see, each action point with its task's live status. */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const client = req.nextUrl.searchParams.get('client') || undefined;
  const kind = req.nextUrl.searchParams.get('kind') || undefined;
  const access = await meetingAccess(user);
  const rows = (await prisma.meeting.findMany({
    where: { ...(client ? { clientId: client } : {}), ...(kind ? { kind } : {}) },
    orderBy: [{ startAt: 'desc' }, { createdAt: 'desc' }], take: 300,
  })).filter((m) => canSeeMeeting(access, m));
  const [states, clients, leads] = await Promise.all([
    withTaskStates(rows),
    prisma.client.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.clientId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, accountLeadId: true } }),
    access.prospects ? prisma.lead.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.leadId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, company: true } }) : Promise.resolve([]),
  ]);
  const cName = new Map(clients.map((c) => [c.id, c])), lName = new Map(leads.map((l) => [l.id, l.company ? `${l.company} (${l.name})` : l.name]));
  return NextResponse.json({
    data: rows.map((m, n) => ({
      id: m.id, source: m.source, title: m.title, startAt: m.startAt ?? m.createdAt, minutes: m.minutes, recordedBy: m.recordedBy,
      attendees: m.attendees, summary: m.summary, link: m.link, kind: m.kind, showClient: m.showClient,
      clientId: m.clientId, clientName: m.clientId ? cName.get(m.clientId)?.name ?? null : null,
      leadId: m.leadId, leadName: m.leadId ? lName.get(m.leadId) ?? null : null,
      canEdit: access.all || (!!m.clientId && cName.get(m.clientId)?.accountLeadId === user.id) || (m.kind !== 'CLIENT' && access.prospects),
      items: states[n],
    })),
  });
}
