import { describe, expect, it } from 'vitest';
import { GAP_MINS, readAwaySince, step } from './autoAttendance';

const t = (hm: string) => new Date(`2026-12-24T${hm}:00+05:30`);

describe('working hours from laptop activity', () => {
  it('opens a session at the first signal of the day', () => {
    expect(step(null, t('09:30'))).toEqual({ start: true, touch: false });
  });
  it('keeps a session going while signals arrive', () => {
    expect(step({ clockIn: t('09:30'), lastSeenAt: t('10:00') }, t('10:01'))).toEqual({ start: false, touch: true });
  });
  it('ends the session at the last signal when the laptop slept, and opens a new one on wake', () => {
    const s = step({ clockIn: t('09:30'), lastSeenAt: t('13:00') }, t('14:05'));
    expect(s.close?.toISOString()).toBe(t('13:00').toISOString());
    expect(s.start).toBe(true);
  });
  it('a short pause under the gap does not split the day', () => {
    expect(step({ clockIn: t('09:30'), lastSeenAt: t('11:00') }, new Date(t('11:00').getTime() + (GAP_MINS - 1) * 60_000)).touch).toBe(true);
  });
  it('ends the session when nobody was at the computer, and opens none until someone is back', () => {
    const s = step({ clockIn: t('09:30'), lastSeenAt: t('12:59') }, t('13:00'), { awaySince: t('12:30') });
    expect(s).toEqual({ close: t('12:30'), start: false, touch: false });
    expect(step(null, t('13:10'), { awaySince: t('12:30') }).start).toBe(false);
  });
  it('never ends a session before it began', () => {
    expect(step({ clockIn: t('12:45'), lastSeenAt: t('12:59') }, t('13:00'), { awaySince: t('12:30') }).close).toEqual(t('12:45'));
  });
  it('a manual Clock out stops new sessions for the day, as does a full day', () => {
    expect(step(null, t('18:00'), { paused: true }).start).toBe(false);
    expect(step(null, t('18:00'), { full: true }).start).toBe(false);
  });
  it('a manual session with no laptop signal yet is kept and starts being tracked', () => {
    expect(step({ clockIn: t('09:30'), lastSeenAt: null }, t('15:00'))).toEqual({ start: false, touch: true });
  });
  it('reads the away time only within the last day, never in the future', () => {
    const now = t('13:00');
    expect(readAwaySince(t('12:30').toISOString(), now)).toEqual(t('12:30'));
    expect(readAwaySince(t('14:00').toISOString(), now)).toEqual(now);
    expect(readAwaySince('2026-12-20T10:00:00Z', now)).toBeNull();
    expect(readAwaySince('nonsense', now)).toBeNull();
    expect(readAwaySince(undefined, now)).toBeNull();
  });
});
