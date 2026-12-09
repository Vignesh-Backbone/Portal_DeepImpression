import { describe, expect, it } from 'vitest';
import { mayPrioritise } from './taskOversight';

describe('task leads', () => {
  it('a lead may change the priority, and only the priority', () => {
    expect(mayPrioritise({ moduleAccess: ['tasklead'], sent: ['priority'] })).toBe(true);
    expect(mayPrioritise({ moduleAccess: ['tasklead'], sent: ['priority', 'dueDate'] })).toBe(false);
    expect(mayPrioritise({ moduleAccess: ['tasklead'], sent: ['assigneeId'] })).toBe(false);
    expect(mayPrioritise({ moduleAccess: ['tasklead'], sent: [] })).toBe(false);
  });
  it('nobody else may', () => {
    expect(mayPrioritise({ moduleAccess: ['activity', 'reassign'], sent: ['priority'] })).toBe(false);
    expect(mayPrioritise({ moduleAccess: null, sent: ['priority'] })).toBe(false);
  });
});
