import { describe, expect, it } from 'vitest';
import { leaveCoversDay } from './leaveDates';

describe('leave days on the calendar', () => {
  const from = '2026-10-05T00:00:00.000Z';
  const to   = '2026-10-13T00:00:00.000Z';
  it('covers the first and last day, and nothing outside', () => {
    expect(leaveCoversDay(from, to, '2026-10-04')).toBe(false);
    expect(leaveCoversDay(from, to, '2026-10-05')).toBe(true);
    expect(leaveCoversDay(from, to, '2026-10-13')).toBe(true);
    expect(leaveCoversDay(from, to, '2026-10-14')).toBe(false);
  });
  it('counts a one-day leave', () => {
    expect(leaveCoversDay('2026-10-28T00:00:00.000Z', '2026-10-28T00:00:00.000Z', '2026-10-28')).toBe(true);
  });
});
