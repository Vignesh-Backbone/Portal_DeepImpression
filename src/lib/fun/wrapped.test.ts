import { describe, expect, it } from 'vitest';
import { hourLabel, istHour, mode, periodRange, personality } from './wrapped';

describe('periodRange', () => {
  it('month is last calendar month', () => {
    expect(periodRange('month', '2026-11-09')).toMatchObject({ from: '2026-10-01', to: '2026-10-31' });
    expect(periodRange('month', '2026-01-05')).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange('month', '2026-03-01')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('year is the financial year so far, or the one that just ended in early April', () => {
    expect(periodRange('year', '2026-11-09')).toMatchObject({ from: '2026-04-01', to: '2026-11-09', label: 'FY 2026-27 so far' });
    expect(periodRange('year', '2027-02-10')).toMatchObject({ from: '2026-04-01', to: '2027-02-10' });
    expect(periodRange('year', '2027-04-03')).toMatchObject({ from: '2026-04-01', to: '2027-03-31', label: 'FY 2026-27' });
  });
});

describe('helpers', () => {
  it('finds the most common value', () => {
    expect(mode([2, 3, 3, 1])).toEqual({ value: 3, count: 2 });
    expect(mode([])).toBeNull();
  });
  it('uses India time for the hour', () => {
    expect(istHour(new Date('2026-11-09T09:30:00Z'))).toBe(15);
    expect(hourLabel(15)).toBe('3 pm');
    expect(hourLabel(0)).toBe('12 am');
  });
  it('picks a personality', () => {
    expect(personality({ finished: 0, onTimePct: null, reviewed: 0, comments: 0, clients: 0 }).name).toBe('The Fresh Start');
    expect(personality({ finished: 10, onTimePct: 90, reviewed: 1, comments: 3, clients: 1 }).name).toBe('The Reliable One');
    expect(personality({ finished: 3, onTimePct: 50, reviewed: 8, comments: 3, clients: 1 }).name).toBe('The Gatekeeper');
    expect(personality({ finished: 25, onTimePct: 60, reviewed: 0, comments: 5, clients: 2 }).name).toBe('The Closer');
  });
});
