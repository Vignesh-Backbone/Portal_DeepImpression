import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { siteUrl } from '@/lib/env';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';
import { kindOf, leadActivityText, matchClient, matchLead, plainText, type MeetingItem } from '@/lib/meetings';

export const maxDuration = 60;

/** The "Backbone Internal" client: tasks from meetings that are not about one brand go there, as private tasks. */
const INTERNAL_CLIENT = 'cmxeojta60001v90ytg3bicol';
/** Clients that are Backbone's own buckets, never a meeting's client. */
const OWN_BUCKETS = INTERNAL_CLIENT_IDS;

const meetingSchema = z.object({
  source:      z.enum(['FATHOM', 'WISPR']),
  sourceId:    z.string().trim().min(1).max(300),
  title:       z.string().trim().max(300).default(''),
  startAt:     z.string().max(40).optional(),
  minutes:     z.coerce.number().int().min(0).max(1440).optional(),
  recordedBy:  z.string().trim().max(120).optional(),
  attendees:   z.string().trim().max(500).optional(),
  guestEmails: z.array(z.string().trim().max(200)).max(100).default([]),
  summary:     z.string().max(20000).optional(),
  link:        z.string().trim().max(500).optional(),
  clientId:    z.string().trim().max(40).optional(),
  items:       z.array(z.object({
    text:       z.string().trim().min(1).max(2000),
    owner:      z.string().trim().max(120).optional(),
    ownerEmail: z.string().trim().max(200).optional(),
    momId:      z.string().trim().max(80).optional(),
  })).max(100).default([]),
});
const bodySchema = z.object({ meetings: z.array(meetingSchema).min(1).max(100) });

const dateOf = (s?: string) => { if (!s) return null; const d = new Date(s.length === 10 ? `${s}T12:00:00+05:30` : s.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : /T|\s/.test(s) ? '+05:30' : '')); return isNaN(+d) ? null : d; };
const firstWord = (s: string) => s.toLowerCase().trim().split(/\s+/)[0] ?? '';

/**
 * POST — meeting minutes from Fathom and Wispr Flow (sent by n8n, admin token). Each meeting is kept once (by source id)
 * and matched to a client or a sales lead. A new prospect meeting is logged on the lead in the Sales Funnel and a new
 * client meeting on the client's timeline. Answers with the Fathom action points that need a Desk task, as ready
 * task bodies for POST /api/tasks (the Wispr ones already come through the MOM tracker).
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  const me = user.id;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const [clientRows, contacts, leads, staff] = await Promise.all([
    prisma.client.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, brands: true, contactEmail: true } }),
    prisma.clientContact.findMany({ select: { clientId: true, email: true } }),
    prisma.lead.findMany({ where: { stage: { notIn: ['WON', 'LOST'] } }, select: { id: true, name: true, company: true, email: true, stage: true } }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, email: true } }),
  ]);
  const clients = clientRows.filter((c) => !OWN_BUCKETS.has(c.id)).map((c) => ({
    id: c.id,
    names: [c.name, ...(Array.isArray(c.brands) ? (c.brands as { name?: string }[]).map((b) => b?.name ?? '') : [])].filter(Boolean),
    emails: [c.contactEmail ?? '', ...contacts.filter((k) => k.clientId === c.id).map((k) => k.email ?? '')].filter(Boolean),
  }));
  const ownerId = (name?: string, email?: string) => {
    const em = (email ?? '').toLowerCase().trim();
    if (em) { const u = staff.find((s) => (s.email ?? '').toLowerCase() === em); if (u) return u.id; }
    const w = firstWord(name ?? '');
    if (w.length < 3) return null;
    const hits = staff.filter((s) => firstWord(s.name ?? '') === w);
    return hits.length === 1 ? hits[0].id : null;
  };

  const out = [];
  for (const m of parsed.data.meetings) {
    const items: MeetingItem[] = m.items.map((i, n) => ({ text: i.text, owner: i.owner || null, momId: i.momId || (m.source === 'FATHOM' ? `fathom:${m.sourceId}:${n + 1}`.slice(0, 80) : null) }));
    const existing = await prisma.meeting.findUnique({ where: { sourceId: m.sourceId } });
    const content = {
      source: m.source, title: m.title || 'Meeting', startAt: dateOf(m.startAt), minutes: m.minutes ?? null,
      recordedBy: m.recordedBy || null, attendees: m.attendees || null, summary: plainText(m.summary) || null,
      items: items as unknown as object[], link: m.link || null,
    };

    const given = m.clientId && clients.some((c) => c.id === m.clientId) ? m.clientId : null;
    const clientId = given ?? matchClient(content.title, m.guestEmails, clients);
    const leadId = clientId ? null : matchLead(content.title, m.guestEmails, leads);
    let meeting;
    if (existing) {
      // refresh what the minutes say; the client or lead only while no person has set it, and only when it now matches
      const rematch = !existing.manual && !existing.clientId && !existing.leadId && (clientId || leadId);
      meeting = await prisma.meeting.update({ where: { id: existing.id }, data: { ...content, ...(rematch ? { clientId, leadId, kind: kindOf(clientId, leadId) } : {}) } });
      if (rematch) await logNew(meeting.id, clientId, leadId);
    } else {
      meeting = await prisma.meeting.create({ data: { ...content, sourceId: m.sourceId, clientId, leadId, kind: kindOf(clientId, leadId) } });
      await logNew(meeting.id, clientId, leadId);
    }
    async function logNew(meetingId: string, clientId: string | null, leadId: string | null) {
      const url = `${siteUrl()}/meetings?open=${meetingId}`;
      const when = content.startAt ?? new Date();
      if (leadId) {
        await prisma.leadActivity.create({ data: { leadId, kind: 'MEETING', ref: `meeting:${m.sourceId}`.slice(0, 300), text: leadActivityText({ ...content, items }, url), createdById: me } });
        const lead = leads.find((l) => l.id === leadId);
        await prisma.lead.update({ where: { id: leadId }, data: lead && (lead.stage === 'NEW' || lead.stage === 'CONTACTED') ? { stage: 'MEETING', stageChangedAt: new Date() } : { updatedAt: new Date() } });
      } else if (clientId) {
        await prisma.clientNote.create({ data: { clientId, authorId: me, kind: 'MEETING', occurredAt: when, body: `${content.title}${items.length ? ` · ${items.length} action point${items.length === 1 ? '' : 's'}` : ''}. Minutes: ${url}` } });
        await prisma.client.update({ where: { id: clientId }, data: { lastContactAt: when } });
      }
    }

    // Fathom action points with a Backbone owner and no task yet
    const tasksToMake = [];
    if (m.source === 'FATHOM') {
      const ids = items.map((i) => i.momId).filter((x): x is string => !!x);
      const have = new Set((await prisma.task.findMany({ where: { momId: { in: ids } }, select: { momId: true } })).map((t) => t.momId));
      const day = (meeting.startAt ?? new Date()).toISOString().slice(0, 10);
      for (let n = 0; n < items.length; n++) {
        const i = items[n], assigneeId = ownerId(m.items[n].owner, m.items[n].ownerEmail);
        if (!i.momId || have.has(i.momId) || !assigneeId) continue;
        const cid = meeting.clientId ?? INTERNAL_CLIENT;
        tasksToMake.push({
          title: i.text.slice(0, 200),
          description: `Action point from the meeting "${meeting.title}" (${day}).${i.text.length > 200 ? ` Full text: ${i.text}` : ''} Minutes: ${siteUrl()}/meetings?open=${meeting.id}`,
          priority: 'P2', clientId: cid, assigneeId, estimatedHours: 0, estimatedMinutes: 30, isPrivate: cid === INTERNAL_CLIENT, status: 'TO_DO', momId: i.momId,
        });
      }
    }
    out.push({ id: meeting.id, sourceId: m.sourceId, kind: meeting.kind, clientId: meeting.clientId, leadId: meeting.leadId, isNew: !existing, tasksToMake });
  }
  return NextResponse.json({ data: out });
}
