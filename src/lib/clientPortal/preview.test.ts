import { describe, expect, it } from 'vitest';
import { mayPreview, seesEveryClient } from './preview';

const dh = { accountLeadId: 'abhishek' };
describe('mayPreview', () => {
  it('admins: any client', () => expect(mayPreview({ id: 'vineeth', role: 'ADMIN' }, dh)).toBe(true));
  it('the account lead: their own client', () => expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, dh)).toBe(true));
  it('another KAM: no', () => expect(mayPreview({ id: 'keerthi', role: 'EMPLOYEE' }, dh)).toBe(false));
  it('no account lead: only those who see every client', () => {
    expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, { accountLeadId: null })).toBe(false);
    expect(mayPreview({ id: 'abhishek', role: 'EMPLOYEE' }, null)).toBe(false);
  });
  it('Arun, Anju and the Operations department: every client', () => {
    expect(mayPreview({ id: 'cbsdang7pee2e9bgyb6iohs97', role: 'EMPLOYEE' }, dh)).toBe(true);
    expect(mayPreview({ id: 'c493nlazeaubf233ra73l5a5o', role: 'EMPLOYEE' }, dh)).toBe(true);
    expect(mayPreview({ id: 'waseem', role: 'EMPLOYEE', department: 'Operations' }, null)).toBe(true);
    expect(seesEveryClient({ id: 'designer', role: 'EMPLOYEE', department: 'Creative' })).toBe(false);
  });
});
