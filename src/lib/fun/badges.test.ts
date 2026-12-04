import { describe, expect, it } from 'vitest';
import { progressOf, shortNumber, tierOf, topEarned } from './badges';

describe('badge tiers', () => {
  const tiers = [10, 50, 100];
  it('works out the tier', () => {
    expect(tierOf(0, tiers)).toBe(0);
    expect(tierOf(10, tiers)).toBe(1);
    expect(tierOf(99, tiers)).toBe(2);
    expect(tierOf(100, tiers)).toBe(3);
  });
  it('shows progress to the next tier', () => {
    expect(progressOf(5, tiers)).toMatchObject({ tier: 0, next: 10, pct: 50 });
    expect(progressOf(30, tiers)).toMatchObject({ tier: 1, next: 50, pct: 50 });
    expect(progressOf(250, tiers)).toMatchObject({ tier: 3, next: null, pct: 100 });
  });
});

describe('short numbers', () => {
  it('formats rupees and counts', () => {
    expect(shortNumber(1_000_000, 'inr')).toBe('₹10L');
    expect(shortNumber(250_000, 'inr')).toBe('₹2.5L');
    expect(shortNumber(7_420, 'n')).toBe('7.4K');
    expect(shortNumber(312, 'n')).toBe('312');
  });
});

describe('top earned badges', () => {
  it('puts gold first and skips unearned ones', () => {
    const list = [
      { id: 'finisher' as const, value: 30, tier: 1 as const, next: 100, pct: 10 },
      { id: 'onTime' as const, value: 120, tier: 3 as const, next: null, pct: 100 },
      { id: 'reviewer' as const, value: 0, tier: 0 as const, next: 10, pct: 0 },
    ];
    expect(topEarned(list).map((b) => b.id)).toEqual(['onTime', 'finisher']);
  });
});
