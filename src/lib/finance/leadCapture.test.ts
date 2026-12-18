import { describe, expect, it } from 'vitest';
import { brandFromSubject, brandKey, domainKey, findLead, proposalInMail, stageAfterProposal } from './leadCapture';

const leads = [
  { id: 'a', name: 'Ravi', company: 'Boat Lifestyle Pvt Ltd', email: 'ravi@boat-lifestyle.com', stage: 'MEETING', updatedAt: '2026-11-01' },
  { id: 'b', name: 'Brita', company: 'BRITA India', email: null, stage: 'LOST', updatedAt: '2026-10-01' },
  { id: 'c', name: 'Brita team', company: 'Brita', email: null, stage: 'CONTACTED', updatedAt: '2026-09-01' },
  { id: 'd', name: 'Someone', company: null, email: 'x@gmail.com', stage: 'NEW', updatedAt: '2026-12-01' },
];

describe('lead capture', () => {
  it('normalises brand names and company domains', () => {
    expect(brandKey('Boat Lifestyle Pvt. Ltd.')).toBe('boatlifestyle');
    expect(domainKey('ravi@boat-lifestyle.com')).toBe('boatlifestyle');
    expect(domainKey('someone@gmail.com')).toBe('');
    expect(domainKey('me@backboneindia.com')).toBe('');
  });
  it('finds the lead by email, brand, domain or a close name, preferring open leads', () => {
    expect(findLead(leads, { email: 'RAVI@boat-lifestyle.com' })?.id).toBe('a');
    expect(findLead(leads, { email: 'neha@boat-lifestyle.com' })?.id).toBe('a');
    expect(findLead(leads, { brand: 'Boat' })?.id).toBe('a'); // short brand inside the full company name
  });
  it('prefers an open lead with the same brand over a lost one', () => {
    expect(findLead(leads, { brand: 'Brita' })?.id).toBe('c');
    expect(findLead(leads, { brand: 'Unknown Co' })).toBeNull();
    expect(findLead(leads, { email: 'y@gmail.com' })).toBeNull();
  });
  it('moves stages forward only, and reopens closed deals', () => {
    expect(stageAfterProposal('NEW')).toBe('PROPOSAL');
    expect(stageAfterProposal('NEGOTIATION')).toBe('NEGOTIATION');
    expect(stageAfterProposal('LOST')).toBe('PROPOSAL');
  });
  it('reads the brand out of proposal subjects', () => {
    expect(brandFromSubject('Proposal – Boat')).toBe('Boat');
    expect(brandFromSubject('Fwd: Backbone x Lenyes: Amazon proposal')).toBe('Lenyes');
    expect(brandFromSubject('FW: Sennheiser Professional x Backbone: e-commerce growth proposal')).toBe('Sennheiser Professional');
    expect(brandFromSubject('Amazon Proposal for Coco Factory')).toBe('Coco Factory');
    expect(brandFromSubject('Revised proposal - Fulva')).toBe('Fulva');
  });
});

describe('WhatsApp forwards', () => {
  it('drops the word WhatsApp from the brand', () => {
    expect(brandFromSubject('WhatsApp proposal - Hoi Polloi')).toBe('Hoi Polloi');
    expect(brandFromSubject('Fwd: Proposal – Snack Zero (WhatsApp)')).toBe('Snack Zero');
  });
});

describe('proposalInMail', () => {
  const m = { fromEmail: 'vineeth@backboneindia.com', to: 'Ravi Kumar <ravi@boat-lifestyle.com>', cc: '', subject: 'Backbone x Boat: Amazon proposal', files: [] as string[] };
  it('reads a proposal sent to a brand, and a WhatsApp one forwarded to info@', () => {
    expect(proposalInMail(m)).toEqual({ channel: 'EMAIL', toEmail: 'ravi@boat-lifestyle.com', toName: 'Ravi Kumar' });
    expect(proposalInMail({ ...m, subject: 'Fulva', files: ['Backbone_Proposal_Fulva.pdf'] })?.channel).toBe('EMAIL');
    expect(proposalInMail({ ...m, to: 'info@backboneindia.com', subject: 'Proposal – Fulva' })?.channel).toBe('WHATSAPP');
  });
  it('ignores mails from outside, colleagues, replies without the file, and non-proposals', () => {
    expect(proposalInMail({ ...m, fromEmail: 'ravi@boat-lifestyle.com' })).toBeNull();
    expect(proposalInMail({ ...m, to: 'anju@backboneindia.com, info@backboneindia.com' })).toBeNull();
    expect(proposalInMail({ ...m, subject: 'Re: Backbone x Boat: Amazon proposal' })).toBeNull();
    expect(proposalInMail({ ...m, subject: 'Monthly report' })).toBeNull();
  });
});
