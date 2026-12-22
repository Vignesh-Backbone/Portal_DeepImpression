/**
 * Keeps meeting minutes: each meeting once (by source id), matched to a client or a sales lead. A new prospect meeting
 * is logged on the lead in the Sales Funnel and a new client meeting on the client's timeline. Used by the n8n feed
 * (/api/meetings/ingest) and by the Fathom pull (fathomSync.ts).
 */
import { prisma } from '@/lib/prisma';
import { siteUrl } from '@/lib/env';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';
import { wrongNamesake } from '@/lib/teamScope';
import { kindOf, leadActivityText, matchClient, matchLead, nextSteps, plainText, sameMeeting, stepOwner, type MeetingItem } from '@/lib/meetings';

/** The "Backbone Internal" client: tasks from meetings that are not about one brand go there, as private tasks. */
const INTERNAL_CLIENT = 'cmxeojta60001v90ytg3bicol';
/** Clients that are Backbone's own buckets, never a meeting's client. */
const OWN_BUCKETS = INTERNAL_CLIENT_IDS;

export interface MeetingInput {
  source: 'FATHOM' | 'WISPR'; sourceId: string; title: string; startAt?: string; minutes?: number; recordedBy?: string; attendees?: string;
  guestEmails: string[]; summary?: string; link?: string; clientId?: string;
  items: { text: string; owner?: string; ownerEmail?: string; momId?: string }[];
  /** Set by the Fathom pull: who recorded it, and whether the client may see it (never when only the team was there). */
  recordedById?: string; showClient?: boolean;
}

const dateOf = (s?: string) => { if (!s) return null; const d = new Date(s.length === 10 ? `${s}T12:00:00+05:30` : s.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : /T|\s/.test(s) ? '+05:30' : '')); return isNaN(+d) ? null : d; };
const firstWord = (s: string) => s.toLowerCase().trim().split(/\s+/)[0] ?? '';


/** Saves the meetings. Each result carries the Fathom action points that still need a task; a meeting two people recorded is kept once. */
export async function ingestMeetings(meetings: MeetingInput[], me: string) {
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
  for (const m of meetings) {
    let items: MeetingItem[] = m.items.map((i, n) => ({ text: i.text, owner: i.owner || null, momId: i.momId || (m.source === 'FATHOM' ? `fathom:${m.sourceId}:${n + 1}`.slice(0, 80) : null) }));
    const existing = await prisma.meeting.findUnique({ where: { sourceId: m.sourceId } });
    // Fathom often sends no action points: then the summary's "Next Steps" are used. Once a meeting has points from its
    // summary they stay, whatever Fathom sends later, so its tasks keep their points and are never made twice.
    const kept = (Array.isArray(existing?.items) ? existing.items : []) as unknown as MeetingItem[];
    const stepId = (n: number) => `fathom:${m.sourceId}:s${n}`.slice(0, 80);
    if (m.source === 'FATHOM' && kept.length && (!items.length || kept[0].momId === stepId(1))) items = kept;
    else if (m.source === 'FATHOM' && !items.length) items = nextSteps(m.summary).map((s, n) => ({ ...s, momId: stepId(n + 1) }));
    const fromSummary = items[0]?.momId === stepId(1);
    const start = dateOf(m.startAt);
    if (!existing && m.source === 'FATHOM' && start) {
      const near = await prisma.meeting.findMany({ where: { source: 'FATHOM', startAt: { gte: new Date(+start - 15 * 60_000), lte: new Date(+start + 15 * 60_000) } }, select: { title: true, attendees: true } });
      if (near.some((x) => sameMeeting(x, { title: m.title, attendees: m.attendees ?? null }))) continue; // a colleague recorded the same meeting
    }
    const content = {
      source: m.source, title: m.title || 'Meeting', startAt: start, minutes: m.minutes ?? null,
      recordedBy: m.recordedBy || null, attendees: m.attendees || null, summary: plainText(m.summary) || null,
      items: items as unknown as object[], link: m.link || null, ...(m.recordedById ? { recordedById: m.recordedById } : {}),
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
      meeting = await prisma.meeting.create({ data: { ...content, sourceId: m.sourceId, clientId, leadId, kind: kindOf(clientId, leadId), ...(m.showClient === false ? { showClient: false } : {}) } });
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
        const i = items[n];
        const named = fromSummary ? stepOwner(i.owner, staff, m.attendees ?? null)?.id ?? null : ownerId(m.items[n]?.owner ?? i.owner ?? undefined, m.items[n]?.ownerEmail);
        // A namesake outside Backbone (Vignesh of Deep Impression): the point goes to whoever recorded the meeting.
        const who = named ? staff.find((s) => s.id === named) : null;
        // From a summary it makes no task: only people of Backbone who are named get one.
        const assigneeId = who && wrongNamesake(who.name, i.text, meeting.title) ? (fromSummary ? null : m.recordedById ?? null) : named;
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
  return out;
}
