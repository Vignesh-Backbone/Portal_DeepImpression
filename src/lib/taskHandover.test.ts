import { describe, it, expect } from 'vitest';
import { mayHandOver } from './taskHandover';

const base = { moduleAccess: ['reassign'], assigneeId: 'me', userId: 'me', changed: ['assigneeId'] };

describe('mayHandOver', () => {
  it('lets a listed person pass on their own task', () => {
    expect(mayHandOver(base)).toBe(true);
  });
  it('refuses someone who is not on the list', () => {
    expect(mayHandOver({ ...base, moduleAccess: ['sales'] })).toBe(false);
    expect(mayHandOver({ ...base, moduleAccess: undefined })).toBe(false);
  });
  it('refuses a task assigned to someone else or to nobody', () => {
    expect(mayHandOver({ ...base, assigneeId: 'other' })).toBe(false);
    expect(mayHandOver({ ...base, assigneeId: null })).toBe(false);
  });
  it('refuses when anything besides the assignee would change', () => {
    expect(mayHandOver({ ...base, changed: ['assigneeId', 'clientId'] })).toBe(false);
    expect(mayHandOver({ ...base, changed: ['isPrivate'] })).toBe(false);
    expect(mayHandOver({ ...base, changed: [] })).toBe(false);
  });
});
