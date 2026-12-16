/**
 * Reads the mails copied to info@ and keeps Cases up to date: a case ID seen for the first time becomes a case (and,
 * unless already closed, a task for the brand's KAM); a case seen again gets the mail's line as an update. Each mail
 * is used once per case (its Gmail id is kept on the update), so scanning the same days again changes nothing.
 */
import { prisma } from '@/lib/prisma';
import { CASE_MAIL_QUERY, casesInMail, isPortalMail, type MailCase } from '@/lib/caseMail';
import { getMessage, listMessages, loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { caseTask, noteOnTask, pushCaseTaskDue, syncCaseTask } from '@/lib/brandCasesServer';
import { isClosed, type CaseUpdate } from '@/lib/brandCases';

type Update = CaseUpdate & { src?: string };
export interface ScanResult { scanned: number; created: number; updated: number; unmatched: number; next: string | null }

export async function scanCaseMail(days: number, pageToken?: string | null, budgetMs = 45_000): Promise<ScanResult> {
  const t0 = Date.now();
  const clients = await prisma.client.findMany({ select: { id: true, name: true } });
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, select: { id: true, name: true } });
  const people = new Map<string, { id: string; name: string } | null>();
  const personFor = async (email: string) => {
    if (!people.has(email)) people.set(email, await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, isActive: true }, select: { id: true, name: true } }));
    return people.get(email) ?? admin;
  };
  const st = await loadCaseMail();
  const unmatched = [...(st.unmatched ?? [])];
  const out: ScanResult = { scanned: 0, created: 0, updated: 0, unmatched: 0, next: null };
  let token = pageToken ?? undefined;
  do {
    const page = await listMessages(CASE_MAIL_QUERY(days), token);
    for (const id of page.ids) {
      const mail = await getMessage(id);
      out.scanned++;
      if (isPortalMail(mail.body)) continue;
      const who = await personFor(mail.fromEmail);
      if (!who) continue;
      for (const c of casesInMail(mail, clients)) {
        const r = await apply(c, mail, who);
        if (r === 'created') out.created++; else if (r === 'updated') out.updated++;
        else if (r === 'unmatched' && !unmatched.some((u) => u.caseId === c.caseId)) { out.unmatched++; unmatched.unshift({ caseId: c.caseId, text: c.text, subject: mail.subject, at: mail.at.toISOString(), platform: c.platform, ...(c.status ? { status: c.status } : {}) }); }
      }
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs);
  out.next = token ?? null;
  await saveCaseMail({ lastScanAt: new Date().toISOString(), lastScan: { scanned: out.scanned, created: out.created, updated: out.updated, days }, unmatched: unmatched.slice(0, 50) });
  return out;
}

async function apply(c: MailCase, mail: { id: string; at: Date; subject: string; fromName: string }, who: { id: string; name: string }): Promise<'created' | 'updated' | 'seen' | 'unmatched'> {
  const existing = await prisma.brandCase.findFirst({ where: { caseId: c.caseId } });
  const update: Update = { at: mail.at.toISOString(), byId: who.id, byName: who.name, text: c.text, client: false, src: mail.id, ...(c.status ? { status: c.status } : {}) };
  if (existing) {
    const ups = (existing.updates ?? []) as unknown as Update[];
    if (ups.some((u) => u.src === mail.id)) return 'seen';
    const status = c.status && !isClosed(existing.status) ? c.status : existing.status;
    await prisma.brandCase.update({ where: { id: existing.id }, data: { updates: [...ups, update] as object[], status, ...(status !== existing.status && isClosed(status) ? { resolvedAt: mail.at } : {}) } });
    await noteOnTask(existing.taskId, who.id, `From the mail "${mail.subject}": ${c.text}`);
    if (status !== existing.status) await syncCaseTask(existing.taskId, existing.status, status, who.id, mail.at);
    if (!isClosed(status)) await pushCaseTaskDue(existing.taskId, who.id, [...ups, update]);
    return 'updated';
  }
  if (!c.clientId) return 'unmatched';
  await createMailCase({ ...c, clientId: c.clientId }, { at: mail.at, subject: mail.subject, fromName: mail.fromName, src: mail.id }, who);
  return 'created';
}

/** Makes the case (and, unless already closed, the KAM's task) for a case ID read from a mail, once its brand is known. */
export async function createMailCase(c: { caseId: string; clientId: string; platform: string; text: string; status?: string }, mail: { at: Date; subject: string; fromName?: string; src?: string }, who: { id: string; name: string }) {
  const status = c.status ?? 'WAITING_MARKETPLACE';
  const update: Update = { at: mail.at.toISOString(), byId: who.id, byName: who.name, text: c.text, client: false, ...(mail.src ? { src: mail.src } : {}), ...(c.status ? { status: c.status as Update['status'] } : {}) };
  const subject = c.text.length > 140 ? `${c.text.slice(0, 137)}…` : c.text;
  const made = await prisma.brandCase.create({
    data: { clientId: c.clientId, platform: c.platform, caseId: c.caseId, subject, details: `${c.text}\n\nRead from the mail "${mail.subject}"${mail.fromName ? ` (${mail.fromName})` : ''}.`, status, raisedById: who.id, updates: [update] as object[], source: 'MAIL', createdAt: mail.at, ...(isClosed(status) ? { resolvedAt: mail.at } : {}) },
  });
  if (!isClosed(status)) {
    const task = await caseTask({ ...made, details: made.details }, who.id, who.name);
    await prisma.brandCase.update({ where: { id: made.id }, data: { taskId: task.id } });
  }
  return made;
}

/**
 * Takes back what the portal's own notification mails added before they were skipped: their updates go, and each mail
 * case's status, title and details are worked out again from the mails that are left.
 */
export async function repairCaseMail(): Promise<{ cases: number; removed: number }> {
  const cases = await prisma.brandCase.findMany({ where: { source: 'MAIL' } });
  const portal = new Map<string, boolean>();
  let removed = 0;
  for (const c of cases) {
    const ups = (c.updates ?? []) as unknown as Update[];
    const keep: Update[] = [];
    for (const u of ups) {
      if (!u.src) { keep.push(u); continue; }
      if (!portal.has(u.src)) portal.set(u.src, isPortalMail((await getMessage(u.src).catch(() => ({ body: '' }))).body));
      if (portal.get(u.src)) removed++; else keep.push(u);
    }
    if (keep.length === ups.length) continue;
    keep.sort((a, b) => a.at.localeCompare(b.at));
    const first = keep[0], last = [...keep].reverse().find((u) => u.status);
    const status = last?.status ?? 'WAITING_MARKETPLACE';
    await prisma.brandCase.update({ where: { id: c.id }, data: {
      updates: keep as object[], status, resolvedAt: isClosed(status) ? new Date(last!.at) : null,
      ...(first ? { subject: first.text.length > 140 ? `${first.text.slice(0, 137)}…` : first.text, details: first.text } : {}),
    } });
  }
  return { cases: cases.length, removed };
}
