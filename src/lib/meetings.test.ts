import { describe, it, expect } from 'vitest';
import { itemState, matchClient, matchLead, kindOf, leadActivityText, plainText } from './meetings';

const clients = [
  { id: 'fulva', names: ['Fulva'], emails: ['ops@fulva.in'] },
  { id: 'dh', names: ['Double Horse', 'Manjilas'], emails: [] },
  { id: 'boat', names: ['Boat'], emails: ['someone@gmail.com'] },
];
const leads = [
  { id: 'l1', name: 'Ravi', company: 'Greenleaf Foods', email: 'ravi@greenleaf.co', stage: 'MEETING' },
  { id: 'l2', name: 'Asha', company: 'Old Co', email: 'asha@oldco.in', stage: 'LOST' },
];

describe('matchClient', () => {
  it('matches a guest on the client company domain', () => expect(matchClient('Weekly call', ['neha@fulva.in'], clients)).toBe('fulva'));
  it('never matches on a free mail domain', () => expect(matchClient('Weekly call', ['x@gmail.com'], clients)).toBeNull());
  it('matches an exact free-mail address', () => expect(matchClient('Weekly call', ['someone@gmail.com'], clients)).toBe('boat'));
  it('matches the longest brand name in the title', () => expect(matchClient('Manjilas ads review', [], clients)).toBe('dh'));
  it('matches initials in capitals', () => expect(matchClient('MOM – DH x Backbone Weekly Review', [], clients)).toBe('dh'));
  it('does not match initials in a word', () => expect(matchClient('dhaba visit', [], clients)).toBeNull());
  it('needs whole words', () => expect(matchClient('Boating trip', [], clients)).toBeNull());
});

describe('matchLead', () => {
  it('matches a lead by company domain', () => expect(matchLead('Intro', ['ceo@greenleaf.co'], leads)).toBe('l1'));
  it('matches a lead by company in the title', () => expect(matchLead('Greenleaf Foods x Backbone', [], leads)).toBe('l1'));
  it('ignores lost leads', () => expect(matchLead('Old Co pitch', ['asha@oldco.in'], leads)).toBeNull());
});

describe('kindOf and itemState', () => {
  it('prefers a client over a lead', () => { expect(kindOf('c', 'l')).toBe('CLIENT'); expect(kindOf(null, 'l')).toBe('PROSPECT'); expect(kindOf(null, null)).toBe('INTERNAL'); });
  it('reads task statuses', () => {
    expect(itemState('DONE')).toBe('DONE'); expect(itemState('CLOSED')).toBe('DONE');
    expect(itemState('TO_DO')).toBe('OPEN'); expect(itemState('CLIENT_REVIEW')).toBe('IN_PROGRESS'); expect(itemState(null)).toBe('NO_TASK');
  });
});

describe('text helpers', () => {
  it('writes the sales funnel note', () => {
    const t = leadActivityText({ title: 'Intro', summary: 'Good call', items: [{ text: 'Send proposal', owner: 'Vineeth', momId: null }], link: null }, 'https://x/m/1');
    expect(t).toContain('Send proposal (Vineeth)'); expect(t).toContain('https://x/m/1');
  });
  it('strips markdown', () => expect(plainText('## Topics\n**Ads** see [link](http://a)')).toBe('Topics\nAds see link'));
});
