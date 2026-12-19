/**
 * Brand replies to proposals, read from the mails copied to info@ (called by the mail scan in taskMailSync.ts), and the
 * open leads as the Dashboard needs them. A reply is kept on the lead as an EMAIL activity with ref "reply:<mail id>";
 * any later note, call, meeting or mail on the lead counts as the answer.
 */
import { prisma } from '@/lib/prisma';
import { istDayKey } from '@/lib/recurringSchedule';
import { domainKey } from '@/lib/finance/leadCapture';
import type { LeadLine } from '@/lib/decisions';
import { isTaskNote, proposalDueSince } from '@/lib/finance/proposalDue';

const OPEN = { stage: { notIn: ['WON', 'LOST'] as never[] } };
const REPLY_DAYS = 21;

interface MailLike { id: string; fromEmail: string; fromName: string; to: string; cc: string; subject: string; at: Date }
const addrs = (s: string) => (s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());

export interface LeadMailLead { id: string; email: string | null; createdById: string }
export const mailLeads = (): Promise<LeadMailLead[]> => prisma.lead.findMany({ where: { ...OPEN, email: { not: null } }, select: { id: true, email: true, createdById: true } });

/** The open lead an address belongs to: the exact address, or the same company domain (never a free mail domain). */
export function leadOfAddress<T extends { email: string | null }>(address: string, leads: T[]): T | null {
  const a = address.toLowerCase(), dk = domainKey(a);
  return leads.find((l) => l.email?.toLowerCase().trim() === a) ?? (dk ? leads.find((l) => domainKey(l.email) === dk) ?? null : null);
}

async function keep(lead: LeadMailLead, ref: string, text: string, at: Date, by: string) {
  if (await prisma.leadActivity.findFirst({ where: { ref }, select: { id: true } })) return;
  await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'EMAIL', ref, text, createdById: by, createdAt: at } });
}

/** A mail from outside the team: kept on the lead when it comes from one. True when it did. */
export async function keepLeadReply(mail: MailLike, body: string, leads: LeadMailLead[]): Promise<boolean> {
  const lead = leadOfAddress(mail.fromEmail, leads);
  if (!lead) return false;
  await keep(lead, `reply:${mail.id}`, `Reply from ${mail.fromName || mail.fromEmail}: ${mail.subject}\n${body.replace(/\s+/g, ' ').trim().slice(0, 300)}`, mail.at, lead.createdById);
  return true;
}

/** A team mail to a lead that has replied: kept on the lead, so the reply no longer waits. */
export async function keepLeadAnswer(mail: MailLike, senderId: string, leads: LeadMailLead[]): Promise<void> {
  for (const a of [...addrs(mail.to), ...addrs(mail.cc)]) {
    const lead = leadOfAddress(a, leads);
    if (!lead) continue;
    if (!(await prisma.leadActivity.findFirst({ where: { leadId: lead.id, ref: { startsWith: 'reply:' } }, select: { id: true } }))) return;
    return keep(lead, `sent:${mail.id}`, `Answered by mail: ${mail.subject}`, mail.at, senderId);
  }
}

/** The open leads with their unanswered reply and the day something last happened on them. */
export async function openLeadLines(now = new Date()): Promise<LeadLine[]> {
  const leads = await prisma.lead.findMany({
    where: OPEN, select: { id: true, name: true, company: true, stage: true, nextFollowUp: true, createdAt: true, stageChangedAt: true, activities: { select: { kind: true, ref: true, text: true, createdAt: true } } },
  });
  return leads.map((l) => {
    const acts = [...l.activities].sort((a, b) => +b.createdAt - +a.createdAt);
    const isReply = (a: { ref: string | null }) => !!a.ref?.startsWith('reply:');
    const last = acts.find((a) => a.kind !== 'STAGE' && !isTaskNote(a));
    const note = acts.find(isTaskNote);
    const waiting = last && isReply(last) && +now - +last.createdAt < REPLY_DAYS * 86_400_000 ? last : null;
    return {
      id: l.id, name: l.name, company: l.company, stage: l.stage, nextFollowUp: l.nextFollowUp, lastTouch: istDayKey(acts[0]?.createdAt ?? l.createdAt),
      reply: waiting ? { at: waiting.createdAt.toISOString(), text: waiting.text.slice(0, 400) } : null,
      proposalDue: proposalDueSince(l, acts, istDayKey(now)), proposalTask: note?.text.match(/\b[A-Z]+-\d+\b/)?.[0] ?? null,
    };
  });
}
