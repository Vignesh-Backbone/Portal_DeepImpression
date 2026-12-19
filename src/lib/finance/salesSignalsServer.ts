/**
 * Database side of the sales hints (rules in salesSignals.ts). Reads the admins' calendars, the mails copied to info@,
 * the tasks and the meeting minutes of the last two weeks, and:
 *  - adds or moves a deal by itself when the hints are clear (a guest's email ties it to an open lead; the brand's own
 *    people on an invite or mail that names them; two kinds of hint agreeing);
 *  - otherwise keeps one waiting "Add to sales funnel?" suggestion per brand, for an admin to add or dismiss;
 *  - links each open deal to its latest proposal deck on Drive and takes the deal value from it when the deck is plain.
 * Each hint is used once (its ref), and a dismissed brand is never added by itself again.
 */
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { INTERNAL_CLIENT_IDS } from '@/lib/internalClients';
import { listEventsWithGuests } from '@/lib/google/calendar';
import { exportText, findProposalFiles } from '@/lib/google/drive';
import { getThreadHeaders, listMessages, loadCaseMail } from '@/lib/google/gmail';
import { CASE_MAILBOX } from '@/lib/caseMail';
import { mailOutOfScope } from '@/lib/teamScope';
import { dealValue, inrText, latestDeck, readCommercials, type DeckFile } from './proposalDeck';
import { ownerId } from './leadCaptureServer';
import { makeProposalTasks, proposalTaskLeads, type ProposalTask } from './proposalTasksServer';
import { stageLabel, type Stage } from './funnel';
import {
  brandsFrom, groupByBrand, inviteSignal, isPerson, mailSignal, minutesSignal, stageAfter, stageRank, taskSignal, type CalendarEvent, type Known, type MailLike, type Signal, type Suggestion,
} from './salesSignals';

const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };
const DAY = 86_400_000;
/** A dismissed brand stays quiet this long, unless a later hint points further along. */
const QUIET_DAYS = 90;

export interface StoredSignal { ref: string; kind: string; text: string; at: string; link: string | null }
const keep = (s: Signal): StoredSignal => ({ ref: s.ref, kind: s.kind, text: s.text, at: s.at, link: s.link });
const actRef = (ref: string) => `sig:${ref}`.slice(0, 300);
const ACT_KIND: Record<string, string> = { INVITE: 'MEETING', PROPOSAL: 'EMAIL', MINUTES: 'MEETING', TASK: 'NOTE', MAIL: 'EMAIL' };

export interface SignalScanResult {
  signals: number; moved: { brand: string; to: string }[]; added: { brand: string; stage: string }[];
  suggested: { brand: string; stage: string; isNew: boolean }[]; decks: { brand: string; deck: string; value: number | null; ask: string | null }[];
  /** deals waiting for their proposal that got a task (or were tied to one already on the list) */
  proposalTasks: ProposalTask[];
  calendarErrors?: string[]; mailError?: string; driveError?: string; taskError?: string;
}

/** Mails copied to info@ in the last `days` days, headers only (one thread read per thread). */
async function recentMails(days: number, budgetMs: number): Promise<MailLike[]> {
  const t0 = Date.now(), out: MailLike[] = [], seen = new Set<string>();
  let token: string | undefined;
  do {
    const page = await listMessages(`{to:${CASE_MAILBOX} cc:${CASE_MAILBOX} deliveredto:${CASE_MAILBOX} from:${CASE_MAILBOX}} newer_than:${days}d -category:promotions -category:social`, token, 100);
    for (const id of page.ids) {
      if (Date.now() - t0 > budgetMs) return out;
      if (seen.has(id)) continue;
      // a thread holds the whole exchange: read it once, keep each message
      const msgs = await getThreadHeaders(id).catch(() => []);
      for (const m of msgs) { seen.add(m.id); out.push({ id: m.id, threadId: id, at: m.at.toISOString(), subject: m.subject, fromEmail: m.fromEmail, to: m.to, cc: m.cc, snippet: m.snippet }); }
      seen.add(id);
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs);
  return out;
}

export async function scanSalesSignals(opts: { daysBack?: number; daysAhead?: number } = {}): Promise<SignalScanResult> {
  const back = opts.daysBack ?? 14, ahead = opts.daysAhead ?? 14;
  const from = new Date(Date.now() - back * DAY), to = new Date(Date.now() + ahead * DAY);
  const out: SignalScanResult = { signals: 0, moved: [], added: [], suggested: [], decks: [], proposalTasks: [] };
  const owner = await ownerId();
  if (!owner) return out;

  const [leads, clientRows, contacts, tasks, meetings, suggestions, admins, team] = await Promise.all([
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
    prisma.user.findMany({ select: { name: true } }),
  ]);

  const known: Known = {
    leads, people: team.map((u) => u.name).filter(Boolean),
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

  let mails: MailLike[] = [];
  try { if ((await loadCaseMail()).refreshToken) mails = (await recentMails(back, 20_000)).filter((m) => !mailOutOfScope({ fromEmail: m.fromEmail, to: m.to, cc: m.cc })); }
  catch (e) { out.mailError = (e as Error).message; }

  // hints already used: logged on a lead, or kept on a suggestion
  const used = new Set((await prisma.leadActivity.findMany({ where: { ref: { startsWith: 'sig:' } }, select: { ref: true } })).map((a) => a.ref!.slice(4)));
  for (const s of suggestions) for (const g of (s.signals as unknown as StoredSignal[]) ?? []) used.add(g.ref);

  const brands = [...brandsFrom([...tasks.map((t) => t.title), ...meetings.map((m) => m.title), ...events.map((e) => e.title)]), ...leads.map((l) => l.company || l.name)].filter((b) => !isPerson(b, known.people));
  const signals: Signal[] = [];
  const seenEvent = new Set<string>();
  for (const e of events) { if (seenEvent.has(e.id)) continue; seenEvent.add(e.id); const s = inviteSignal(e, known); if (s) signals.push(s); }
  for (const m of mails) { const s = mailSignal(m, known); if (s) signals.push(s); }
  // a "Send proposal to <brand>" task Desk made for a deal: once done, that deal moves to Proposal without asking
  const taskLead = await proposalTaskLeads();
  for (const t of tasks) {
    const s = taskSignal({ ...t, updatedAt: t.updatedAt.toISOString() }, known, brands);
    if (!s) continue;
    const own = s.kind === 'PROPOSAL' ? leads.find((l) => l.id === taskLead.get(t.id)) : undefined;
    signals.push(own ? { ...s, leadId: own.id, sure: own.stage !== 'WON' && own.stage !== 'LOST' } : s);
  }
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
      await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'STAGE', text: `Moved to ${stageLabel(next)} (${s.kind === 'INVITE' ? 'meeting invite' : s.kind === 'PROPOSAL' ? 'proposal task marked done' : 'hint'} seen by Desk)`, createdById: owner } });
      lead.stage = next;
      out.moved.push({ brand: lead.company || lead.name, to: next });
    }
  }

  // Clear on their own (strong): add or move the deal. Unclear: one waiting suggestion per brand.
  for (const g of groupByBrand(fresh.filter((x) => !x.sure))) {
    const lead = g.leadId ? leads.find((l) => l.id === g.leadId) : null;
    if (lead && !stageAfter(lead.stage, g.stage)) {
      // already that far: keep the hints on the deal's history, nothing to ask
      if (isOpenStage(lead.stage)) for (const x of g.signals) await prisma.leadActivity.create({ data: { leadId: lead.id, kind: ACT_KIND[x.kind] ?? 'NOTE', text: x.text, ref: actRef(x.ref), createdById: owner } });
      continue;
    }
    const mine = suggestions.filter((x) => x.brandKey === g.brandKey || (Math.min(x.brandKey.length, g.brandKey.length) >= 5 && (x.brandKey.includes(g.brandKey) || g.brandKey.includes(x.brandKey))));
    const open = mine.find((x) => x.status === 'OPEN');
    const dismissed = mine.find((x) => x.status === 'DISMISSED');
    const said = mine.find((x) => x.status !== 'OPEN' && x.decidedAt && +x.decidedAt > Date.now() - QUIET_DAYS * DAY);
    if (!open && said && stageRank(g.stage) <= stageRank(said.stage)) continue; // dismissed or added already, nothing new

    if (g.strong && !dismissed) {
      const r = await applyGroup(g, owner, open?.id ?? null);
      if (r.created) out.added.push({ brand: r.brand, stage: r.stage }); else out.moved.push({ brand: r.brand, to: r.stage });
      continue;
    }
    if (open) {
      const stage = stageRank(g.stage) > stageRank(open.stage) ? g.stage : (open.stage as Stage);
      await prisma.salesSuggestion.update({ where: { id: open.id }, data: { stage, signals: [...((open.signals as unknown as StoredSignal[]) ?? []), ...g.signals.map(keep)] as unknown as object[], ...(g.leadId && !open.leadId ? { leadId: g.leadId } : {}) } });
      out.suggested.push({ brand: g.brand, stage, isNew: false });
      continue;
    }
    await prisma.salesSuggestion.create({ data: { brandKey: g.brandKey, brand: g.brand, email: g.email, stage: g.stage, leadId: g.leadId, signals: g.signals.map(keep) as unknown as object[] } });
    out.suggested.push({ brand: g.brand, stage: g.stage, isNew: true });
  }

  await linkDecks(owner, out);
  try { out.proposalTasks = await makeProposalTasks(owner); } catch (e) { out.taskError = (e as Error).message; }

  const asked = out.suggested.filter((s) => s.isNew);
  if (asked.length) {
    await createNotification(owner, 'SYSTEM', `Add to sales funnel? ${asked.length === 1 ? asked[0].brand : `${asked.length} brands`}`,
      `Desk spotted ${asked.map((s) => `${s.brand} (${stageLabel(s.stage)})`).join(', ')} in your meetings, mails and tasks. Add or dismiss on the Sales page.`, '/sales', { email: false });
  }
  if (out.added.length || out.moved.length) {
    await createNotification(owner, 'SYSTEM', 'Sales funnel updated by Desk',
      [...out.added.map((a) => `Added ${a.brand} (${stageLabel(a.stage)})`), ...out.moved.map((m) => `${m.brand} → ${stageLabel(m.to)}`)].join(' · ') + '. Each card shows why; change or delete it if it is wrong.', '/sales', { email: false });
  }
  return out;
}

const isOpenStage = (st: string) => st !== 'WON' && st !== 'LOST';

/** A clear group of hints: add the brand (or move its deal), log every hint, tie its minutes to the deal. */
async function applyGroup(g: Suggestion, owner: string, openSuggestionId: string | null) {
  let leadId = g.leadId, created = false;
  const existing = leadId ? await prisma.lead.findUnique({ where: { id: leadId } }) : null;
  if (existing) {
    const next = stageAfter(existing.stage, g.stage);
    if (next) {
      await prisma.lead.update({ where: { id: existing.id }, data: { stage: next, stageChangedAt: new Date(), ...(!existing.email && g.email ? { email: g.email } : {}) } });
      await prisma.leadActivity.create({ data: { leadId: existing.id, kind: 'STAGE', text: `Moved to ${stageLabel(next)} by Desk (${g.signals.length} hint${g.signals.length === 1 ? '' : 's'} below)`, createdById: owner } });
    }
  } else {
    const kinds = new Set(g.signals.map((x) => x.kind));
    const lead = await prisma.lead.create({
      data: {
        name: g.brand, company: g.brand, email: g.email, stage: g.stage, ownerId: owner, createdById: owner,
        source: `Found by Desk (${[...kinds].map((k) => ({ INVITE: 'invite', MAIL: 'mail', MINUTES: 'minutes', PROPOSAL: 'proposal', TASK: 'task' }[k])).join(', ')})`,
      },
    });
    leadId = lead.id; created = true;
    await prisma.leadActivity.create({ data: { leadId, kind: 'STAGE', text: `Added as ${stageLabel(g.stage)} by Desk: the hints below agree. Delete it if this is not a deal.`, createdById: owner } });
  }
  for (const x of g.signals) {
    await prisma.leadActivity.create({ data: { leadId: leadId!, kind: ACT_KIND[x.kind] ?? 'NOTE', text: x.text, ref: actRef(x.ref), createdById: owner } });
    if (x.ref.startsWith('meeting:')) await prisma.meeting.updateMany({ where: { id: x.ref.slice(8), clientId: null, manual: false }, data: { leadId, kind: 'PROSPECT' } });
  }
  if (openSuggestionId) await prisma.salesSuggestion.update({ where: { id: openSuggestionId }, data: { status: 'ADDED', decidedById: owner, decidedAt: new Date(), resultLeadId: leadId } });
  return { created, brand: existing ? (existing.company || existing.name) : g.brand, stage: existing ? (stageAfter(existing.stage, g.stage) ?? existing.stage) : g.stage };
}

/**
 * Each open deal gets its latest proposal deck from Drive. The deal value is taken from the deck only when it states
 * the fees plainly; otherwise the fees found are kept as terms and Vineeth is asked once per deck.
 */
async function linkDecks(owner: string, out: SignalScanResult) {
  let files: (DeckFile & { mimeType: string })[];
  try { files = await findProposalFiles(); } catch (e) { out.driveError = (e as Error).message; return; }
  if (!files.length) return;
  const open = await prisma.lead.findMany({ where: { stage: { notIn: ['WON', 'LOST'] } }, select: { id: true, name: true, company: true, valueInr: true, valueFromDeck: true, proposalFileId: true, proposalAt: true, proposalFinal: true } });
  const questions: string[] = [];
  for (const l of open) {
    if (l.proposalFinal) continue; // the proposal actually sent is on the deal: Drive drafts do not replace it
    const hit = latestDeck(files, l.company || l.name) ?? (l.company ? latestDeck(files, l.name) : null);
    if (!hit) continue;
    const f = hit.deck as DeckFile & { mimeType: string };
    if (l.proposalFileId === f.id && l.proposalAt && +l.proposalAt >= +new Date(f.modifiedTime)) continue; // already read this version
    let text = '';
    try { text = await exportText(f.id, f.mimeType); } catch { /* keep the link even when the text cannot be read */ }
    const v = text ? dealValue(readCommercials(text), hit.others.length) : { value: null, terms: '', why: 'Desk cannot read this kind of file (only Google Docs and Slides)' };
    const setValue = v.value != null && (l.valueInr == null || l.valueFromDeck);
    await prisma.lead.update({
      where: { id: l.id },
      data: { proposalFileId: f.id, proposalName: f.name.slice(0, 200), proposalUrl: f.url, proposalAt: new Date(f.modifiedTime), terms: v.terms || null, ...(setValue ? { valueInr: v.value, valueFromDeck: true } : {}) },
    });
    const brand = l.company || l.name;
    await prisma.leadActivity.create({
      data: {
        leadId: l.id, kind: 'NOTE', ref: actRef(`deck:${f.id}:${f.modifiedTime}`), createdById: owner,
        text: `Proposal deck linked: ${f.name}${f.url ? ` (${f.url})` : ''}.${v.terms ? ` Fees: ${v.terms}.` : ''} ${setValue ? `Deal value set to ${inrText(v.value!)} (first year).` : v.value != null ? 'A value was already set by hand, so it was kept.' : `No value taken: ${v.why}.`}`,
      },
    });
    out.decks.push({ brand, deck: f.name, value: setValue ? v.value : null, ask: v.value == null ? v.why : null });
    if (v.value == null) questions.push(`${brand}: ${v.why}`);
  }
  if (questions.length) {
    await createNotification(owner, 'SYSTEM', `Deal value to confirm: ${questions.length === 1 ? questions[0].split(':')[0] : `${questions.length} deals`}`,
      `${questions.join(' | ')}. Set the value on the deal in the Sales page.`, '/sales', { email: false });
  }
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

