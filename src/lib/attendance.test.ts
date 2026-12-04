import { describe, expect, it } from 'vitest';
import { parseIstTime } from './attendance';

describe('parseIstTime', () => {
  it('reads a time typed with no zone as India time, not UTC', () => {
    expect(parseIstTime('2026-10-16T09:30:00').toISOString()).toBe('2026-10-16T04:00:00.000Z');
    expect(parseIstTime('2026-10-16T18:30:00').toISOString()).toBe('2026-10-16T13:00:00.000Z');
  });
  it('leaves a time that already has a zone exactly as given', () => {
    expect(parseIstTime('2026-10-16T09:30:00+05:30').toISOString()).toBe('2026-10-16T04:00:00.000Z');
    expect(parseIstTime('2026-10-16T04:00:00.000Z').toISOString()).toBe('2026-10-16T04:00:00.000Z');
  });
});
