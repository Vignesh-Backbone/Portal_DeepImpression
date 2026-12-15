import { describe, expect, it } from 'vitest';
import { brandOfMail, greetingName, lineOf, matchTeamName, nameMentions, noReplyNeeded, replyOwner, threadOf, waId, type BrandRule, type TeamPerson } from './taskTalk';

const team: TeamPerson[] = [
  { id: 'waseem', name: 'Mohd Waseem Ansari', email: 'waseem@backboneindia.com' },
  { id: 'faheem', name: 'Mohd Faheem Ansari', email: 'faheem@backboneindia.com' },
  { id: 'veeresh', name: 'Veeresh K B', email: 'veereshkb@backboneindia.com' },
  { id: 'keerthi', name: 'Keerthi Narayanan', email: 'keerthin@backboneindia.com' },
  { id: 'prejith', name: 'Prejith Narayan', email: 'prejith@backboneindia.com' },
];

describe('matchTeamName', () => {
  it('matches a full WhatsApp name to the one person who shares two name words', () => {
    expect(matchTeamName('mohd Waseem Ansari', team)).toBe('waseem');
    expect(matchTeamName('mohd Faheem Ansari', team)).toBe('faheem');
  });
  it('matches on a first name alone when no one else has it', () => {
    expect(matchTeamName('Veeresh Veeru', team)).toBe('veeresh');
    expect(matchTeamName('Waseem', team)).toBe('waseem');
  });
  it('does not guess from a shared surname or a common word', () => {
    expect(matchTeamName('Ansari', team)).toBeNull();
    expect(matchTeamName('Mohd', team)).toBeNull();
    expect(matchTeamName('Anand', team)).toBeNull();
  });
});

describe('greetingName', () => {
  it('reads the name the mail greets', () => {
    expect(greetingName('Hi Waseem, Could you please confirm')).toBe('Waseem');
    expect(greetingName('Hi Waseem Bhai, This was dispatched')).toBe('Waseem');
    expect(greetingName('Dear Keerthi,\nPlease find')).toBe('Keerthi');
  });
  it('gives nothing for a general greeting', () => {
    expect(greetingName('Dear Sir/Madam, Please find attached')).toBeNull();
    expect(greetingName('Hi team, please see')).toBeNull();
    expect(greetingName('Please find attached the PO')).toBeNull();
  });
});

describe('replyOwner', () => {
  const MB = 'info@backboneindia.com';
  it('prefers the person the mail greets', () => {
    expect(replyOwner({ to: 'keerthin@backboneindia.com, info@backboneindia.com', body: 'Dear Waseem, we have scheduled' }, team, 'keerthi', MB)).toBe('waseem');
  });
  it('else the first team member in To', () => {
    expect(replyOwner({ to: 'info@backboneindia.com, Keerthi <keerthin@backboneindia.com>', body: 'Dear Sir/Madam' }, team, 'veeresh', MB)).toBe('keerthi');
  });
  it('else the brand KAM, and nobody when there is none', () => {
    expect(replyOwner({ to: 'info@backboneindia.com', body: 'Hello team' }, team, 'veeresh', MB)).toBe('veeresh');
    expect(replyOwner({ to: 'info@backboneindia.com', body: 'Hello team' }, team, null, MB)).toBeNull();
  });
});

describe('brandOfMail', () => {
  const rules: BrandRule[] = [
    { clientId: 'bsy', name: 'BSY', domains: ['priisindia.com'], words: ['bsy'], kamId: null },
    { clientId: 'nibit', name: 'Nibit', domains: ['gmail.com'], words: ['nibit'], kamId: null },
  ];
  it('finds the brand by its mail domain', () => {
    expect(brandOfMail({ fromEmail: 'ecommerceassistant1@priisindia.com', to: '', cc: '', subject: 'shipment plan' }, rules)?.clientId).toBe('bsy');
  });
  it('ignores free mail domains, and falls back to the brand name in the subject', () => {
    expect(brandOfMail({ fromEmail: 'someone@gmail.com', to: '', cc: '', subject: 'Hello' }, rules)).toBeNull();
    expect(brandOfMail({ fromEmail: 'po@etrade.com', to: '', cc: '', subject: 'Nibit Internatonal _ ETRADE--New PO' }, rules)?.clientId).toBe('nibit');
  });
});

describe('small helpers', () => {
  it('reads the thread from a Reply task', () => {
    expect(threadOf('Open the mail: https://mail.google.com/mail/?authuser=info@backboneindia.com#all/1a2646f03a6a3a15')).toBe('1a2646f03a6a3a15');
    expect(threadOf('no link')).toBeNull();
  });
  it('skips no-reply senders and Amazon case mails', () => {
    expect(noReplyNeeded('no-reply@amazon.in', 'Your PO')).toBe(true);
    expect(noReplyNeeded('vendor@amazon.com', '[CASE 13585614212] Urgent Follow-Up')).toBe(true);
    expect(noReplyNeeded('adarsh@priisindia.com', 'BSY shipment plan')).toBe(false);
  });
  it('finds the line evidence came from', () => {
    const lines = [
      { at: new Date(), name: 'Waseem', userId: 'waseem', team: true, text: 'Shipment booked for BLR4, POD attached' },
      { at: new Date(), name: 'Adarsh', userId: null, team: false, text: 'Thanks' },
    ];
    expect(lineOf('Shipment booked for BLR4', lines)?.userId).toBe('waseem');
    expect(lineOf('ok', lines)).toBeNull();
  });
});

describe('nameMentions', () => {
  const people = new Map([['59640066904195', { name: 'Mohd Waseem Ansari', userId: 'waseem' }], ['111385967112408', { name: 'Naren', userId: null }]]);
  it('puts names in place of WhatsApp IDs and lists the team members mentioned once', () => {
    expect(nameMentions('@59640066904195 Pls share the PDF @111385967112408 @59640066904195', people)).toEqual({
      text: '@Mohd Waseem Ansari (team) Pls share the PDF @Naren (not team) @Mohd Waseem Ansari (team)', mentions: ['waseem'],
    });
  });
  it('keeps unknown IDs unnamed and leaves other numbers and addresses alone', () => {
    expect(nameMentions('@99999999999999 order 203637871628340, mail a@b.com', people)).toEqual({ text: '@someone order 203637871628340, mail a@b.com', mentions: [] });
  });
  it('reads the digits of a sender ID', () => { expect(waId('203637871628340@lid')).toBe('203637871628340'); });
});
