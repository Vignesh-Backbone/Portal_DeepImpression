/**
 * Database side of the sales hints (rules in salesSignals.ts). Reads the admins' calendars, the tasks and the meeting
 * minutes of the last two weeks, and:
 *  - moves an existing lead by itself only when a guest's email or company domain ties the meeting to it;
 *  - otherwise keeps one waiting "Add to sales funnel?" suggestion per brand, for an admin to add or dismiss.
 * Each hint is used once (its ref), and a dismissed brand is not suggested again unless a later hint goes further.
 */
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';
import { listEventsWithGuests } from '@/lib/google/calendar';
import { ownerId } from './leadCaptureServer';
import { stageLabel, type Stage } from './funnel';
import {
  brandsFrom, groupByBrand, inviteSignal, minutesSignal, stageAfter, stageRank, taskSignal, type CalendarEvent, type Known, type Signal,
} from './salesSignals';

const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };
const DAY = 86_400_000;
/** A dismissed brand stays quiet this long, unless a later hint points further along. */
const QUIET_DAYS = 90;

export interface StoredSignal { ref: string; kind: string; text: string; at: string; link: string | null }
const keep = (s: Signal): StoredSignal => ({ ref: s.ref, kind: s.kind, text: s.text, at: s.at, link: s.link });
const actRef = (ref: string) => `sig:${ref}`.slice(0, 300);
const ACT_KIND: Record<string, string> = { INVITE: 'MEETING', PROPOSAL: 'EMAIL', MINUTES: 'MEETING' };

export interface SignalScanResult { signals: number; moved: { brand: string; to: string }[]; suggested: { brand: string; stage: string; isNew: boolean }[]; calendarErrors?: string[] }

export async function scanSalesSignals(opts: { daysBack?: number; daysAhead?: number } = {}): Promise<SignalScanResult> {
  const back = opts.daysBack ?? 14, ahead = opts.daysAhead ?? 14;
  const from = new Date(Date.now() - back * DAY), to = new Date(Date.now() + ahead * DAY);
  const out: SignalScanResult = { signals: 0, moved: [], suggested: [] };
  const owner = await ownerId();
  if (!owner) return out;

  const [leads, clientRows, contacts, tasks, meetings, suggestions, admins] = await Promise.all([
    prisma.lead.findMany({ select: { id: true, name: true, company: true, email: true, stage: true, updatedAt: true } }),
    prisma.client.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, brands: true, contactEmail: true } }),
    prisma.clientContact.findMany({ select: { clientId: true, email: true } }),
    prisma.task.findMany({
      where: { ...LIVE, updatedAt: { gte: from }, OR: [{ title: { contains: 'proposal', mode: 'insensitive' } }, { title: { contains: ' with ', mode: 'insensitive' } }] },
      select: { id: true, humanId: true, title: true, description: true, status: true, updatedAt: true }, take: 300,
    }),
    prisma.meeting.findMany({
      where: { startAt: { gte: from }, clientId: null, leadId: null, manual: false },
      select: { id: true, title: true, summary: true, items: true, startAt: true, attendees: true }, take: 200,
    }),
    prisma.salesSuggestion.findMany({ select: { id: true, brandKey: true, stage: true, status: true, signals: true, decidedAt: true, leadId: true } }),
    prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true, calendarLink: true } }),
  ]);

  const known: Known = {
    leads,
    clients: clientRows.filter((c) => !INTERNAL_CLIENT_IDS.has(c.id)).map((c) => ({
      names: [c.name, ...(Array.isArray(c.brands) ? (c.brands as { name?: string }[]).map((b) => b?.name ?? '') : [])].filter(Boolean),
      emails: [c.contactEmail ?? '', ...contacts.filter((k) => k.clientId === c.id).map((k) => k.email ?? '')].filter(Boolean),
    })),
  };

  const events: CalendarEvent[] = [];
  for (const a of admins.filter((u) => u.calendarLink)) {
    try { events.push(...await listEventsWithGuests(a.id, from, to)); }
    catch (e) { (out.calendarErrors ??= []).push((e as Error).message); }
  }

  // hints already used: logged on a lead, or kept on a suggestion
  const used = new Set((await prisma.leadActivity.findMany({ where: { ref: { startsWith: 'sig:' } }, select: { ref: true } })).map((a) => a.ref!.slice(4)));
  for (const s of suggestions) for (const g of (s.signals as unknown as StoredSignal[]) ?? []) used.add(g.ref);

  const brands = [...brandsFrom([...tasks.map((t) => t.title), ...meetings.map((m) => m.title), ...events.map((e) => e.title)]), ...leads.map((l) => l.company || l.name)];
  const signals: Signal[] = [];
  const seenEvent = new Set<string>();
  for (const e of events) { if (seenEvent.has(e.id)) continue; seenEvent.add(e.id); const s = inviteSignal(e, known); if (s) signals.push(s); }
  for (const t of tasks) { const s = taskSignal({ ...t, updatedAt: t.updatedAt.toISOString() }, known, brands); if (s) signals.push(s); }
  for (const m of meetings) {
    const s = minutesSignal({ ...m, startAt: m.startAt?.toISOString() ?? null, items: (m.items as unknown as { text: string }[]) ?? [] }, known, brands);
    if (s) signals.push(s);
  }
  const fresh = signals.filter((s) => !used.has(s.ref));
  out.signals = fresh.length;

  // Sure: an existing open lead, tied by a guest's email. Log it and move it forward.
  for (const s of fresh.filter((x) => x.sure && x.leadId)) {
    const lead = leads.find((l) => l.id === s.leadId)!;
    const next = stageAfter(lead.stage, s.stage);
    await prisma.leadActivity.create({ data: { leadId: lead.id, kind: ACT_KIND[s.kind], text: s.text, ref: actRef(s.ref), createdById: owner } });
    if (next) {
      await prisma.lead.update({ where: { id: lead.id }, data: { stage: next, stageChangedAt: new Date() } });
      await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'STAGE', text: `Moved to ${stageLabel(next)} (${s.kind === 'INVITE' ? 'meeting invite' : 'hint'} seen by Desk)`, createdById: owner } });
      lead.stage = next;
      out.moved.push({ brand: lead.company || lead.name, to: next });
    }
  }

  // Not sure: one waiting suggestion per brand.
  for (const g of groupByBrand(fresh.filter((x) => !x.sure))) {
    const lead = g.leadId ? leads.find((l) => l.id === g.leadId) : null;
    if (lead && !stageAfter(lead.stage, g.stage)) continue; // already that far (or closed): nothing to ask
    const mine = suggestions.filter((s) => s.brandKey === g.brandKey || (Math.min(s.brandKey.length, g.brandKey.length) >= 5 && (s.brandKey.includes(g.brandKey) || g.brandKey.includes(s.brandKey))));
    const open = mine.find((s) => s.status === 'OPEN');
    const said = mine.find((s) => s.status !== 'OPEN' && s.decidedAt && +s.decidedAt > Date.now() - QUIET_DAYS * DAY);
    if (!open && said && stageRank(g.stage) <= stageRank(said.stage)) continue; // dismissed or added already, nothing new
    if (open) {
      const stage = stageRank(g.stage) > stageRank(open.stage) ? g.stage : (open.stage as Stage);
      await prisma.salesSuggestion.update({ where: { id: open.id }, data: { stage, signals: [...((open.signals as unknown as StoredSignal[]) ?? []), ...g.signals.map(keep)] as unknown as object[], ...(g.leadId && !open.leadId ? { leadId: g.leadId } : {}) } });
      out.suggested.push({ brand: g.brand, stage, isNew: false });
      continue;
    }
    await prisma.salesSuggestion.create({ data: { brandKey: g.brandKey, brand: g.brand, email: g.email, stage: g.stage, leadId: g.leadId, signals: g.signals.map(keep) as unknown as object[] } });
    out.suggested.push({ brand: g.brand, stage: g.stage, isNew: true });
  }
  const added = out.suggested.filter((s) => s.isNew);
  if (added.length) {
    await createNotification(owner, 'SYSTEM', `Add to sales funnel? ${added.length === 1 ? added[0].brand : `${added.length} brands`}`,
      `Desk spotted ${added.map((s) => `${s.brand} (${stageLabel(s.stage)})`).join(', ')} in your meetings and tasks. Add or dismiss on the Sales page.`, '/sales', { email: false });
  }
  return out;
}

/** An admin said yes: add the brand to the funnel (or move its lead), log every hint on it, tie the minutes to it. */
export async function acceptSuggestion(id: string, userId: string, edit: { brand?: string; stage?: Stage } = {}) {
  const s = await prisma.salesSuggestion.findUnique({ where: { id } });
  if (!s || s.status !== 'OPEN') return null;
  const brand = (edit.brand?.trim() || s.brand).slice(0, 120);
  const stage = edit.stage ?? (s.stage as Stage);
  const sigs = (s.signals as unknown as StoredSignal[]) ?? [];
  let leadId = s.leadId;
  const existing = leadId ? await prisma.lead.findUnique({ where: { id: leadId } }) : null;
  if (existing) {
    const next = stageAfter(existing.stage, stage) ?? (existing.stage === 'LOST' || existing.stage === 'WON' ? stage : null);
    if (next) {
      await prisma.lead.update({ where: { id: existing.id }, data: { stage: next, stageChangedAt: new Date(), ...(existing.stage === 'LOST' ? { lostReason: null } : {}), ...(!existing.email && s.email ? { email: s.email } : {}) } });
      await prisma.leadActivity.create({ data: { leadId: existing.id, kind: 'STAGE', text: `${existing.stage === 'LOST' ? 'Reopened' : 'Moved'} to ${stageLabel(next)} (Desk's suggestion, approved)`, createdById: userId } });
    }
  } else {
    const kinds = new Set(sigs.map((g) => g.kind));
    const lead = await prisma.lead.create({
      data: {
        name: brand, company: brand, email: s.email, stage, ownerId: userId, createdById: userId,
        source: kinds.has('INVITE') ? 'Meeting invite' : kinds.has('PROPOSAL') ? 'Proposal (task)' : 'Meeting minutes',
      },
    });
    leadId = lead.id;
    await prisma.leadActivity.create({ data: { leadId, kind: 'STAGE', text: `Added as ${stageLabel(stage)} (Desk's suggestion, approved)`, createdById: userId } });
  }
  for (const g of sigs) {
    await prisma.leadActivity.create({ data: { leadId: leadId!, kind: ACT_KIND[g.kind] ?? 'NOTE', text: g.text, ref: actRef(g.ref), createdById: userId } });
    if (g.ref.startsWith('meeting:')) {
      await prisma.meeting.updateMany({ where: { id: g.ref.slice(8), clientId: null }, data: { leadId, kind: 'PROSPECT', manual: true } });
    }
  }
  await prisma.salesSuggestion.update({ where: { id }, data: { status: 'ADDED', decidedById: userId, decidedAt: new Date(), resultLeadId: leadId, brand, stage } });
  return { leadId: leadId!, brand, stage };
}

export async function dismissSuggestion(id: string, userId: string) {
  const r = await prisma.salesSuggestion.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'DISMISSED', decidedById: userId, decidedAt: new Date() } });
  return r.count > 0;
}

