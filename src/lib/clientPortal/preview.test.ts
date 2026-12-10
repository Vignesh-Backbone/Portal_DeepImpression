import { describe, expect, it } from 'vitest';
import { mayPreview } from './preview';

describe('who may open the client view', () => {
  const dh = { accountLeadId: 'abhishek' };
  it('admins: any client', () => expect(mayPreview({ id: 'vineeth', role: 'ADMIN' }, dh)).toBe(true));
  it('the account lead: their own client', () => expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, dh)).toBe(true));
  it('another KAM: no', () => expect(mayPreview({ id: 'keerthi', role: 'EMPLOYEE' }, dh)).toBe(false));
  it('a client with no lead, or not found: no', () => {
    expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, { accountLeadId: null })).toBe(false);
    expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, null)).toBe(false);
  });
});

describe('mayPreview for Arun', () => {
  it('Arun may open any brand view', () => expect(mayPreview({ id: 'cbsdang7pee2e9bgyb6iohs97', role: 'EMPLOYEE' }, { accountLeadId: 'someone' })).toBe(true));
});
