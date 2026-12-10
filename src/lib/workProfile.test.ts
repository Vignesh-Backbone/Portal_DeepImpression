import { describe, it, expect } from 'vitest';
import { cleanTags, summariseMonth, tenure, istMonthStart, MAX_TAGS } from './workProfile';

const d = (s: string) => new Date(s);

describe('cleanTags', () => {
  it('trims, drops blanks and case-insensitive repeats, keeps the first spelling', () => {
    expect(cleanTags(['  Amazon India ', 'amazon india', '', 'Noon', '  '])).toEqual(['Amazon India', 'Noon']);
  });
  it('caps the count and the length', () => {
    const many = Array.from({ length: 30 }, (_, i) => `Tag ${i}`);
    expect(cleanTags(many)).toHaveLength(MAX_TAGS);
    expect(cleanTags(['x'.repeat(80)])[0]).toHaveLength(40);
  });
});

describe('summariseMonth', () => {
  const now = d('2026-12-10T06:00:00Z'); // 10 Dec, India time
  it('counts done this month, open, overdue and on-time share', () => {
    const r = summariseMonth([
      { status: 'DONE',   dueDate: d('2026-12-05T00:00:00Z'), doneAt: d('2026-12-04T10:00:00Z'), closedAt: null }, // on time
      { status: 'CLOSED', dueDate: d('2026-12-02T00:00:00Z'), doneAt: null, closedAt: d('2026-12-03T10:00:00Z') }, // late
      { status: 'DONE',   dueDate: null, doneAt: d('2026-12-08T10:00:00Z'), closedAt: null },                      // no due date
      { status: 'DONE',   dueDate: null, doneAt: d('2026-11-20T10:00:00Z'), closedAt: null },                      // last month
      { status: 'IN_PROGRESS', dueDate: d('2026-12-01T00:00:00Z'), doneAt: null, closedAt: null },                 // overdue
      { status: 'TO_DO', dueDate: d('2026-12-10T00:00:00Z'), doneAt: null, closedAt: null },                       // due today
      { status: 'TO_DO', dueDate: null, doneAt: null, closedAt: null },
    ], now);
    expect(r).toEqual({ done: 3, open: 3, overdue: 1, onTimePct: 50 });
  });
  it('uses India time for the month edge', () => {
    // 31 Nov 20:00 UTC is 1 Dec 01:30 in India
    const r = summariseMonth([{ status: 'DONE', dueDate: null, doneAt: d('2026-11-30T20:00:00Z'), closedAt: null }], now);
    expect(r.done).toBe(1);
  });
  it('has no on-time share when nothing had a due date', () => {
    expect(summariseMonth([], now).onTimePct).toBeNull();
  });
});

describe('tenure', () => {
  const now = d('2026-12-10T06:00:00Z');
  it('reads in years and months', () => {
    expect(tenure(d('2024-09-01T06:00:00Z'), now)).toBe('2 yrs 3 mos');
    expect(tenure(d('2025-12-10T06:00:00Z'), now)).toBe('1 yr');
    expect(tenure(d('2026-07-15T06:00:00Z'), now)).toBe('4 mos');
  });
  it('reads in days in the first month, and null before joining', () => {
    expect(tenure(d('2026-11-28T06:00:00Z'), now)).toBe('12 days');
    expect(tenure(d('2026-12-20T06:00:00Z'), now)).toBeNull();
  });
});

describe('istMonthStart', () => {
  it('is midnight on the 1st in India', () => {
    expect(istMonthStart(d('2026-12-10T06:00:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });
});
