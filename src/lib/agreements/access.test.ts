import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/requireAuth', () => ({ requireAuth: vi.fn() }));
vi.mock('next/headers', () => ({ headers: vi.fn() }));
import { AGREEMENTS_OWNER, cleanEmails, mayOpen } from './access';

describe('agreements access', () => {
  it('always lets the owner in, and only listed emails besides', () => {
    expect(mayOpen(AGREEMENTS_OWNER, [])).toBe(true);
    expect(mayOpen('Vineethayyappan@BackboneIndia.com', [])).toBe(true);
    expect(mayOpen('anju@backboneindia.com', [])).toBe(false);
    expect(mayOpen('anju@backboneindia.com', ['anju@backboneindia.com'])).toBe(true);
    expect(mayOpen(null, ['x@y.z'])).toBe(false);
  });
  it('cleans the list: lower case, valid, no duplicates, no owner', () => {
    expect(cleanEmails([' Anju@BackboneIndia.com ', 'anju@backboneindia.com', 'nope', AGREEMENTS_OWNER, 5])).toEqual(['anju@backboneindia.com']);
    expect(cleanEmails('x')).toEqual([]);
  });
  it('treats every owner alike: always in, never on the added list', () => {
    for (const o of ['anjunair@backboneindia.com', ' Prejith@BackboneIndia.com ']) expect(mayOpen(o, [])).toBe(true);
    expect(cleanEmails(['anjunair@backboneindia.com', 'prejith@backboneindia.com', 'kam@backboneindia.com'])).toEqual(['kam@backboneindia.com']);
  });
});
