/** Database side of proposal capture and agreement → Won. See leadCapture.ts for the matching rules. */
import { prisma } from '@/lib/prisma';
import { brandFromSubject, findLead, stageAfterProposal } from './leadCapture';

const OWNER_EMAIL = 'vineethayyappan@backboneindia.com';

/** Who captured leads belong to: Vineeth, or the first admin if his account is missing. */
export async function ownerId(): Promise<string | null> {
  const v = await prisma.user.findFirst({ where: { email: OWNER_EMAIL }, select: { id: true } });
  if (v) return v.id;
  return (await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id ?? null;
}

const LEAD_FIELDS = { id: true, name: true, company: true, email: true, stage: true, updatedAt: true, proposalAt: true, proposalFinal: true } as const;

export interface ProposalInput {
  channel: 'EMAIL' | 'WHATSAPP';
  messageId?: string | null;
  subject?: string | null;
  brand?: string | null;
  toEmail?: string | null;
  toName?: string | null;
  valueInr?: number | null;
  /** the proposal file attached to the mail: linked to the deal as its latest deck */
  deck?: { name: string; url: string | null; at: Date } | null;
}

const deckFields = (p: ProposalInput, before?: Date | null) =>
  p.deck && (!before || +p.deck.at > +before)
    ? { proposalFileId: `mail:${p.messageId ?? ''}`.slice(0, 200), proposalName: p.deck.name.slice(0, 200), proposalUrl: p.deck.url, proposalAt: p.deck.at }
    : {};

/** A proposal was sent: move the brand's lead to Proposal, or add the brand as a new lead. Same Message-ID twice does nothing. */
export async function captureProposal(p: ProposalInput) {
  if (p.messageId && (await prisma.leadActivity.findFirst({ where: { ref: p.messageId }, select: { leadId: true } }))) {
    return { result: 'duplicate' as const };
  }
  const brand = (p.brand?.trim() || brandFromSubject(p.subject) || '').slice(0, 120) || null;
  if (!brand && !p.toEmail) return { result: 'skipped' as const, reason: 'No brand in the subject and no recipient.' };
  const owner = await ownerId();
  if (!owner) return { result: 'skipped' as const, reason: 'No admin account to own the lead.' };

  const how = p.channel === 'WHATSAPP' ? 'on WhatsApp' : 'by email';
  const text = `Proposal sent ${how}${p.subject ? `: ${p.subject.slice(0, 200)}` : ''}`;
  const leads = await prisma.lead.findMany({ select: LEAD_FIELDS });
  const hit = findLead(leads, { brand, email: p.toEmail });

  if (hit) {
    const next = stageAfterProposal(hit.stage);
    const moved = next !== hit.stage;
    await prisma.lead.update({
      where: { id: hit.id },
      data: {
        ...(moved ? { stage: next, stageChangedAt: new Date(), wonAt: null, lostReason: null } : {}),
        ...(p.valueInr ? { valueInr: p.valueInr } : {}),
        ...(!hit.email && p.toEmail ? { email: p.toEmail } : {}),
        ...(hit.proposalFinal ? {} : deckFields(p, hit.proposalAt)),
      },
    });
    await prisma.leadActivity.create({ data: { leadId: hit.id, kind: 'EMAIL', text, ref: p.messageId ?? null, createdById: owner } });
    if (moved) await prisma.leadActivity.create({ data: { leadId: hit.id, kind: 'STAGE', text: `${hit.stage === 'LOST' ? 'Reopened' : 'Moved'} to Proposal (proposal sent ${how})`, createdById: owner } });
    return { result: 'updated' as const, leadId: hit.id, stage: next };
  }

  const lead = await prisma.lead.create({
    data: {
      name: (p.toName?.trim() || brand || p.toEmail || 'New brand').slice(0, 120), company: brand, email: p.toEmail ?? null,
      source: p.channel === 'WHATSAPP' ? 'Proposal (WhatsApp)' : 'Proposal (email)', stage: 'PROPOSAL',
      valueInr: p.valueInr ?? null, ownerId: owner, createdById: owner, ...deckFields(p),
    },
  });
  await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'EMAIL', text, ref: p.messageId ?? null, createdById: owner } });
  return { result: 'created' as const, leadId: lead.id, stage: 'PROPOSAL' };
}

/** An agreement was created in the portal: its brand's deal is Won. Never throws: the agreement must save either way. */
export async function markWonFromAgreement(a: { agreementId: string; brand: string; legalName?: string | null; email?: string | null; userId: string }) {
  try {
    const leads = await prisma.lead.findMany({ select: LEAD_FIELDS });
    const hit = findLead(leads, { brand: a.brand, email: a.email }) ?? (a.legalName ? findLead(leads, { brand: a.legalName }) : null);
    if (hit) {
      if (hit.stage !== 'WON') {
        await prisma.lead.update({ where: { id: hit.id }, data: { stage: 'WON', wonAt: new Date(), stageChangedAt: new Date(), lostReason: null, nextFollowUp: null, agreementId: a.agreementId } });
        await prisma.leadActivity.create({ data: { leadId: hit.id, kind: 'STAGE', text: `Won: agreement created for ${a.brand}`, createdById: a.userId } });
      } else {
        await prisma.lead.update({ where: { id: hit.id }, data: { agreementId: a.agreementId } });
      }
      return hit.id;
    }
    const lead = await prisma.lead.create({
      data: { name: a.brand, company: a.legalName || a.brand, email: a.email ?? null, source: 'Agreement', stage: 'WON', wonAt: new Date(), ownerId: a.userId, createdById: a.userId, agreementId: a.agreementId },
    });
    await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'STAGE', text: `Added as Won: agreement created for ${a.brand}`, createdById: a.userId } });
    return lead.id;
  } catch (e) {
    console.error('[sales funnel] could not mark the deal won from the agreement', e);
    return null;
  }
}
