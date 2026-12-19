import { describe, expect, it } from 'vitest';
import { brandInText, brandsFrom, groupByBrand, inviteSignal, isPerson, mailSignal, minutesSignal, stageAfter, taskSignal, type Known } from './salesSignals';

const known: Known = {
  leads: [
    { id: 'l1', name: 'Prima Donna (Precot)', company: 'Prima Donna', email: 'buyer@precot.com', stage: 'PROPOSAL', updatedAt: '2026-12-15' },
    { id: 'l2', name: 'Bosch', company: 'Bosch', email: null, stage: 'PROPOSAL', updatedAt: '2026-12-15' },
    { id: 'l3', name: 'Acme', company: 'Acme Foods', email: 'ravi@acmefoods.in', stage: 'CONTACTED', updatedAt: '2026-12-10' },
  ],
  clients: [{ names: ['BSY', 'Sri Krishna Sweets'], emails: ['rajeevcherian@priisindia.com'] }, { names: ['Double Horse'], emails: ['ops@doublehorse.in'] }],
};

describe('brand in a title', () => {
  it('reads the brand from the usual meeting and task titles', () => {
    expect(brandInText('Backbone X krispino')).toBe('krispino');
    expect(brandInText('MoM – Backbone X sennheiser – 16 Dec 2026')).toBe('sennheiser');
    expect(brandInText('Krispino x Backbone')).toBe('Krispino');
    expect(brandInText('Meeting with Melting Aromas (UK launch)')).toBe('Melting Aromas');
    expect(brandInText('Send proposal to Biji US')).toBe('Biji US');
    expect(brandInText('Email Melting Aromas proposal re: UK category study + GTM')).toBe('Melting Aromas');
    expect(brandInText('(Internal) Plan Sennheiser scope (incl. D2C/social decision) and send proposal')).toBe('Sennheiser');
    expect(brandInText("Discuss launching Melting Aromas' brand on Amazon UK.")).toBe('Melting Aromas');
  });
  it('finds nothing in titles that name no brand', () => {
    expect(brandInText('Impromptu Google Meet Meeting')).toBeNull();
    expect(brandInText('DI X BB')).toBeNull();
    expect(brandInText('MOM – 2026-12-15 – Weekly Review-Internal')).toBeNull();
    expect(brandInText('Prepare the proposal deck with quote')).toBeNull();
  });
});

describe('calendar invites', () => {
  const ev = (title: string, guests: string[]) => ({ id: 'e1', title, start: '2026-12-19T12:00:00+05:30', guests: [{ email: 'vineethayyappan@backboneindia.com' }, ...guests.map((email) => ({ email }))] });
  it('suggests a new brand from an invite, named as in the title', () => {
    const s = inviteSignal(ev('Backbone X krispino', ['founder@krispino.in']), known)!;
    expect(s).toMatchObject({ brand: 'krispino', stage: 'MEETING', sure: false, leadId: null, email: 'founder@krispino.in' });
  });
  it('moves an existing lead by itself when a guest is from its company', () => {
    expect(inviteSignal(ev('Quick chat', ['ceo@acmefoods.in']), known)).toMatchObject({ leadId: 'l3', sure: true });
  });
  it('ignores the team, partners and clients', () => {
    expect(inviteSignal(ev('Amazon Ads API onboarding', []), known)).toBeNull();
    expect(inviteSignal(ev('DI X BB', ['vignesh@deepimpression.in']), known)).toBeNull();
    expect(inviteSignal(ev('Salpido Backbone X Flipkart Meeting', ['kam@flipkart.com']), known)).toBeNull();
    expect(inviteSignal(ev('BSY X Backbone', ['rajeevcherian@priisindia.com']), known)).toBeNull();
    expect(inviteSignal(ev('Noon Meeting', ['ops@doublehorse.in', 'x@gmail.com']), known)).toBeNull();
  });
  it('leaves repeating meetings and client meetings with marketplace people alone', () => {
    expect(inviteSignal({ ...ev('DH x Backbone Weekly Review', ['annie@manjilas.com']), recurring: true }, known)).toBeNull();
    expect(inviteSignal(ev('Sri Krishna Sweets | Ads', ['amit@flipkart.com', 'cmo@srikrishnasweets.net']), known)).toBeNull();
  });
  it('spells the brand as the title does and finds a lead by a name inside its own name', () => {
    expect(inviteSignal(ev('KDM | Exploring online channel opportunities', ['mayur@kdmindia.in']), known)?.brand).toBe('KDM');
    expect(inviteSignal(ev('Quick Commerce Meeting Precot - Backbone', ['vidhya@precot.com']), { ...known, leads: [{ ...known.leads[0], email: null }] })).toMatchObject({ brand: 'Precot', leadId: 'l1' });
  });
  it('uses the company domain when the title names nobody', () => {
    expect(inviteSignal(ev('Intro call', ['mayur@kdmindia.in']), known)?.brand).toBe('Kdmindia');
  });
});

describe('tasks and minutes', () => {
  it('a done "send proposal" task is a proposal; an open one or a deck to prepare is not', () => {
    const t = { id: 't1', humanId: 'TASK-298', title: '(Internal) Plan Sennheiser scope (incl. D2C/social decision) and send proposal', status: 'DONE', updatedAt: '2026-12-18' };
    expect(taskSignal(t, known)).toMatchObject({ brand: 'Sennheiser', stage: 'PROPOSAL', sure: false });
    expect(taskSignal({ ...t, status: 'TO_DO' }, known)).toBeNull();
    expect(taskSignal({ ...t, title: 'Prepare the proposal deck with quote (ops, catalog, content, ads, CAM)' }, known)).toBeNull();
  });
  it('a proposal for a lead in the funnel points at that lead', () => {
    expect(taskSignal({ id: 't2', humanId: 'TASK-1', title: 'Send proposal to Bosch', status: 'DONE', updatedAt: '2026-12-18' }, known)?.leadId).toBe('l2');
  });
  it('minutes with no brand in the title find it in the summary or in task names', () => {
    const m = { id: 'm1', title: 'Impromptu Google Meet Meeting', startAt: '2026-12-18T06:01:00Z', attendees: null,
      summary: "Meeting Purpose\n\nDiscuss launching Melting Aromas' brand on Amazon UK.\n\nKey Takeaways", items: [{ text: 'Email Melting Aromas proposal re: UK category study + GTM' }] };
    expect(minutesSignal(m, known)).toMatchObject({ brand: 'Melting Aromas', stage: 'MEETING' });
    const n = { ...m, summary: 'Meeting Purpose\n\nTalk about the UK launch for the aroma brand.', items: [] };
    expect(minutesSignal(n, known, ['Melting Aromas'])).toBeNull(); // no name at all: nothing to suggest
    expect(minutesSignal({ ...n, summary: 'Purpose: UK launch and pricing for Melting Aromas candles.' }, known, ['Melting Aromas'])?.brand).toBe('Melting Aromas');
  });
  it('client minutes and minutes that do not sound like a sale are left alone', () => {
    const m = { id: 'm2', title: 'MoM – Sri Krishna Sweets | Ads – 15 Dec 2026', startAt: null, attendees: null, summary: 'Scope of ads for Sri Krishna Sweets', items: [] };
    expect(minutesSignal(m, known)).toBeNull();
    expect(minutesSignal({ ...m, title: 'MoM – Backbone X Zeta – 1 Dec 2026', summary: 'Order report dates.' }, known)).toBeNull();
  });
});

describe('grouping and stages', () => {
  it('one suggestion per brand, at the furthest stage', () => {
    const k = { ...known, leads: [] };
    const g = groupByBrand([
      inviteSignal({ id: 'e2', title: 'Backbone X sennheiser', start: '2026-12-16T13:00:00+05:30', guests: [{ email: 'a@sennheiser.com' }] }, k)!,
      taskSignal({ id: 't1', humanId: 'TASK-298', title: 'Plan Sennheiser scope and send proposal', status: 'DONE', updatedAt: '2026-12-18' }, k)!,
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ stage: 'PROPOSAL', email: 'a@sennheiser.com' });
    expect(g[0].signals).toHaveLength(2);
  });
  it('moves forward only and leaves closed deals alone', () => {
    expect(stageAfter('CONTACTED', 'MEETING')).toBe('MEETING');
    expect(stageAfter('PROPOSAL', 'MEETING')).toBeNull();
    expect(stageAfter('WON', 'PROPOSAL')).toBeNull();
    expect(stageAfter('LOST', 'MEETING')).toBeNull();
  });
  it('collects brand names from titles', () => {
    expect(brandsFrom(['Meeting with Melting Aromas (UK launch)', 'DI X BB', 'Send proposal to Biji US'])).toEqual(['Melting Aromas', 'Biji US']);
  });
});

describe('mails, tasks and how sure Desk is', () => {
  const mail = (over: Partial<import('./salesSignals').MailLike>) => ({ id: 'm1', threadId: 't1', at: '2026-12-17T10:00:00Z', subject: '', fromEmail: 'vineethayyappan@backboneindia.com', to: '', cc: 'info@backboneindia.com', ...over });
  it('the team writing to a new company about an intro is Contacted, and clear when the subject names it', () => {
    expect(mailSignal(mail({ subject: 'Backbone x Krispino – introduction', to: 'Ravi <ravi@krispino.in>' }), known)).toMatchObject({ brand: 'Krispino', stage: 'CONTACTED', strong: true });
    expect(mailSignal(mail({ subject: 'Revised commercials', to: 'mayur@kdmindia.in' }), known)).toMatchObject({ stage: 'NEGOTIATION', strong: false });
  });
  it('a company asking about services is a New lead, never clear on its own', () => {
    expect(mailSignal(mail({ fromEmail: 'owner@zestyfoods.com', to: 'info@backboneindia.com', subject: 'Enquiry about your Amazon services' }), known)).toMatchObject({ stage: 'NEW', strong: false, email: 'owner@zestyfoods.com' });
  });
  it('leaves proposal mails, clients, partners, free mail and team-only mails alone', () => {
    expect(mailSignal(mail({ subject: 'Proposal – Krispino', to: 'ravi@krispino.in' }), known)).toBeNull();
    expect(mailSignal(mail({ subject: 'Pricing discussion', to: 'cmo@srikrishnasweets.net' }), known)).toBeNull();
    expect(mailSignal(mail({ subject: 'Partnership discussion', to: 'kam@flipkart.com' }), known)).toBeNull();
    expect(mailSignal(mail({ fromEmail: 'someone@gmail.com', subject: 'Enquiry' }), known)).toBeNull();
    expect(mailSignal(mail({ subject: 'Pricing review', to: 'anju@backboneindia.com' }), known)).toBeNull();
    expect(mailSignal(mail({ subject: 'Re: V008 | Manufacturer & Private Label Enquiry | Incense', to: 'exports@meltingaromas.in' }), known)).toBeNull();
  });
  it('a planned meeting task is Contacted, a done one Meeting', () => {
    const t = { id: 't306', humanId: 'TASK-306', title: 'Meeting with Melting Aromas (UK launch)', status: 'TO_DO', updatedAt: '2026-12-17' };
    expect(taskSignal(t, known)).toMatchObject({ brand: 'Melting Aromas', stage: 'CONTACTED', kind: 'TASK' });
    expect(taskSignal({ ...t, status: 'DONE' }, known)?.stage).toBe('MEETING');
  });
  it('a group is clear with one strong hint or two kinds agreeing', () => {
    const k = { ...known, leads: [] };
    const ev = { id: 'e', title: 'Backbone X krispino', start: '2026-12-19T12:00:00+05:30', guests: [{ email: 'ravi@krispino.in' }] };
    expect(groupByBrand([inviteSignal(ev, k)!])[0].strong).toBe(true);
    const m = { id: 'm', title: 'Impromptu Google Meet Meeting', startAt: '2026-12-18T06:00:00Z', attendees: null, summary: "Meeting Purpose\n\nDiscuss launching Melting Aromas' brand on Amazon UK.", items: [] };
    expect(groupByBrand([minutesSignal(m, k)!])[0].strong).toBe(false);
    const t = taskSignal({ id: 't', humanId: 'TASK-306', title: 'Meeting with Melting Aromas (UK launch)', status: 'TO_DO', updatedAt: '2026-12-17' }, k)!;
    expect(groupByBrand([minutesSignal(m, k)!, t])[0]).toMatchObject({ strong: true, stage: 'MEETING' });
  });
});

describe('the team is never a brand', () => {
  const k: Known = { ...known, people: ['Anju Nair', 'Arun Das', 'Mohd Waseem Ansari'] };
  const task = (title: string, status = 'DONE') => taskSignal({ id: 't9', humanId: 'TASK-9', title, status, updatedAt: '2026-12-18' }, k, ['Anju', 'Sennheiser']);
  it('knows a team member by full name, first name or first two names', () => {
    expect(isPerson('Anju', k.people)).toBe(true);
    expect(isPerson('Anju Nair', k.people)).toBe(true);
    expect(isPerson('Mohd Waseem', k.people)).toBe(true);
    expect(isPerson('Anjali Foods', k.people)).toBe(false);
    expect(isPerson('Arun Ice Creams', k.people)).toBe(false);
  });
  it('a meeting, call or proposal "with Anju" is not a deal', () => {
    expect(task('Meeting with Anju')).toBeNull();
    expect(task('Send proposal to Anju for review')).toBeNull();
    expect(task('Call with Anju Nair', 'TO_DO')).toBeNull();
    expect(minutesSignal({ id: 'm9', title: 'Discussion with Anju', summary: 'Pricing and proposal for next quarter', items: [], startAt: null, attendees: null }, k, ['Anju'])).toBeNull();
    expect(task('Share Sennheiser proposal with Anju')?.brand).toBe('Sennheiser');
  });
  it('an invite titled after a team member falls back to the guest company', () => {
    const s = inviteSignal({ id: 'e9', title: 'Meeting with Anju', start: '2026-12-19T12:00:00+05:30', guests: [{ email: 'anju@backboneindia.com' }, { email: 'ravi@krispino.in' }] }, k);
    expect(s?.brand).toBe('Krispino');
  });
});
