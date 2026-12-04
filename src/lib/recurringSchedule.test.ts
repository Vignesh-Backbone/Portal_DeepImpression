import { describe, expect, it } from 'vitest';
import { daysWaiting, occursOn, runId, scheduleText, shortDay, skipOpenReason, SKIP_OPEN_TEXT, waitingLabel, type Schedule } from './recurringSchedule';
import { recurringShape, scheduleProblem } from './recurringSchema';

const noHolidays = () => false;
const base: Schedule = { frequency: 'DAILY', weekdays: [], dayOfMonth: null, startDate: '2026-11-01', endDate: null };

describe('occursOn', () => {
  it('daily: Monday to Saturday, never Sunday', () => {
    expect(occursOn(base, '2026-11-09', noHolidays)).toBe(true);  // Mon
    expect(occursOn(base, '2026-11-14', noHolidays)).toBe(true);  // Sat
    expect(occursOn(base, '2026-11-15', noHolidays)).toBe(false); // Sun
  });
  it('skips holidays, days before the start and after the end', () => {
    expect(occursOn(base, '2026-11-10', (k) => k === '2026-11-10')).toBe(false);
    expect(occursOn(base, '2026-10-31', noHolidays)).toBe(false);
    expect(occursOn({ ...base, endDate: '2026-11-11' }, '2026-11-12', noHolidays)).toBe(false);
  });
  it('weekly: only the chosen weekdays', () => {
    const s: Schedule = { ...base, frequency: 'WEEKLY', weekdays: [1, 4] };
    expect(occursOn(s, '2026-11-09', noHolidays)).toBe(true);  // Mon
    expect(occursOn(s, '2026-11-10', noHolidays)).toBe(false); // Tue
    expect(occursOn(s, '2026-11-12', noHolidays)).toBe(true);  // Thu
  });
  it('monthly: moves past a Sunday or holiday, and uses the last day of a short month', () => {
    const s: Schedule = { ...base, frequency: 'MONTHLY', dayOfMonth: 15 };
    // 15 Nov 2026 is a Sunday, so it moves to Monday 16th
    expect(occursOn(s, '2026-11-15', noHolidays)).toBe(false);
    expect(occursOn(s, '2026-11-16', noHolidays)).toBe(true);
    const end: Schedule = { ...base, frequency: 'MONTHLY', dayOfMonth: 31, startDate: '2026-01-01' };
    expect(occursOn(end, '2026-02-28', noHolidays)).toBe(true);
  });
});

describe('labels', () => {
  it('describes the schedule', () => {
    expect(scheduleText({ frequency: 'DAILY', weekdays: [], dayOfMonth: null })).toBe('Every working day (Mon to Sat)');
    expect(scheduleText({ frequency: 'WEEKLY', weekdays: [4, 1], dayOfMonth: null })).toBe('Every Mon, Thu');
    expect(scheduleText({ frequency: 'MONTHLY', weekdays: [], dayOfMonth: 1 })).toBe('Monthly, on the 1st');
  });
  it('shows "Not done for N days" only once a day has been skipped', () => {
    expect(waitingLabel(0)).toBeNull();
    expect(waitingLabel(undefined)).toBeNull();
    expect(waitingLabel(2)).toBe('Not done for 3 days');
    expect(daysWaiting(2)).toBe(3);
  });
  it('keeps the skip reason searchable and the run id unique per day', () => {
    expect(skipOpenReason('TASK-12')).toContain(SKIP_OPEN_TEXT);
    expect(runId('abc', '2026-11-09')).toBe('abc:2026-11-09');
    expect(shortDay('2026-11-09')).toBe('9 Nov');
  });
});

describe('form rules', () => {
  const ok = { title: 'Lead report', clientId: 'c1', estimatedMinutes: 30, frequency: 'WEEKLY' as const, weekdays: [], startDate: '2026-11-09' };
  it('needs a weekday for weekly and a day for monthly', () => {
    const p = recurringShape.parse(ok);
    expect(scheduleProblem({ ...p, dayOfMonth: null, endDate: null })).toMatch(/weekday/);
    expect(scheduleProblem({ ...p, frequency: 'MONTHLY', dayOfMonth: null, endDate: null })).toMatch(/day of the month/);
    expect(scheduleProblem({ ...p, weekdays: [1], dayOfMonth: null, endDate: '2026-11-01' })).toMatch(/before the start/);
    expect(scheduleProblem({ ...p, weekdays: [1], dayOfMonth: null, endDate: null })).toBeNull();
  });
  it('refuses tiny estimates', () => {
    expect(recurringShape.safeParse({ ...ok, estimatedMinutes: 2 }).success).toBe(false);
  });
});
