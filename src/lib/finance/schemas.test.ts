import { describe, expect, it } from 'vitest';
import { leadCreate, leadUpdate } from './schemas';

describe('lead schemas', () => {
  it('a new lead starts at New', () => {
    expect(leadCreate.parse({ name: 'Fulva' }).stage).toBe('NEW');
  });
  it('an edit changes only what it sends (no stage reset, no cleared lost reason)', () => {
    expect(leadUpdate.parse({ name: 'Prima Donna' })).toEqual({ name: 'Prima Donna' });
    expect(leadUpdate.parse({ stage: 'LOST', lostReason: 'Price' })).toEqual({ stage: 'LOST', lostReason: 'Price' });
    expect(leadUpdate.safeParse({ stage: 'MAYBE' }).success).toBe(false);
  });
});
