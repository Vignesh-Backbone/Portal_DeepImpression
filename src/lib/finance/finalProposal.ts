/** "Add the final proposal to the sales funnel": the proposal actually sent, with its fees, put on the brand's deal. */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { findLead } from './leadCapture';
import { finalDeal, inrText } from './proposalDeck';
import { stageLabel, type Stage } from './funnel';

const RANK: Record<string, number> = { NEW: 0, CONTACTED: 1, MEETING: 2, PROPOSAL: 3, NEGOTIATION: 4, WON: 5, LOST: -1 };

export const finalProposalInput = z.object({
  leadId:      z.string().max(40).optional(),
  brand:       z.string().trim().min(1).max(120),
  email:       z.string().trim().email().max(200).optional().or(z.literal('')),
  contactName: z.string().trim().max(120).optional(),
  fileName:    z.string().trim().min(1).max(200),
  url:         z.string().trim().url().max(1000).optional().or(z.literal('')),
  sentAt:      z.coerce.date().optional(),
  monthlyInr:  z.number().min(0).max(1e9),
  oneTimeInr:  z.number().min(0).max(1e9).optional().nullable(),
  variable:    z.string().trim().max(120).optional().nullable(),
  extra:       z.string().trim().max(300).optional().nullable(),
  stage:       z.enum(['PROPOSAL', 'NEGOTIATION', 'WON']).optional(),
});
export type FinalProposalInput = z.infer<typeof finalProposalInput>;

/** Puts the sent proposal on the brand's deal (adds the brand if it is not in the funnel) and sets the value from its fees. */
export async function recordFinalProposal(d: FinalProposalInput, userId: string) {
  const { value, terms } = finalDeal(d);
  const stage: Stage = d.stage ?? 'PROPOSAL';
  const email = d.email || null;
  const at = d.sentAt ?? new Date();
  const fields = {
    proposalFileId: `final:${d.fileName}`.slice(0, 200), proposalName: d.fileName, proposalUrl: d.url || null, proposalAt: at,
    proposalFinal: true, terms, valueInr: value, valueFromDeck: false,
  };
  const note = `Final proposal added: ${d.fileName}${d.url ? ` (${d.url})` : ''}. Fees: ${terms || 'none stated'}. Deal value ${inrText(value)} (first year of fixed fees).`;

  const leads = d.leadId
    ? await prisma.lead.findMany({ where: { id: d.leadId } })
    : await prisma.lead.findMany({ orderBy: { updatedAt: 'desc' }, take: 2000 });
  const hit = d.leadId ? leads[0] ?? null : findLead(leads, { brand: d.brand, email });

  if (hit) {
    const forward = hit.stage === 'LOST' || RANK[stage] > (RANK[hit.stage] ?? 0);
    await prisma.lead.update({
      where: { id: hit.id },
      data: {
        ...fields, ...(!hit.email && email ? { email } : {}),
        ...(forward ? { stage, stageChangedAt: new Date(), lostReason: null, wonAt: stage === 'WON' ? new Date() : null } : {}),
      },
    });
    await prisma.leadActivity.create({ data: { leadId: hit.id, kind: 'NOTE', text: note, createdById: userId } });
    if (forward) await prisma.leadActivity.create({ data: { leadId: hit.id, kind: 'STAGE', text: `${hit.stage === 'LOST' ? 'Reopened' : 'Moved'} to ${stageLabel(stage)} (final proposal added)`, createdById: userId } });
    return { result: 'updated' as const, leadId: hit.id, brand: hit.company || hit.name, stage: forward ? stage : hit.stage, valueInr: value, terms };
  }

  const lead = await prisma.lead.create({
    data: {
      name: (d.contactName || d.brand).slice(0, 120), company: d.brand, email, source: 'Final proposal', stage,
      ownerId: userId, createdById: userId, wonAt: stage === 'WON' ? new Date() : null, ...fields,
    },
  });
  await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'STAGE', text: `Added as ${stageLabel(stage)} (final proposal)`, createdById: userId } });
  await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'NOTE', text: note, createdById: userId } });
  return { result: 'created' as const, leadId: lead.id, brand: d.brand, stage, valueInr: value, terms };
}
