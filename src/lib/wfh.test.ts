import { describe, expect, it } from 'vitest';
import { addDays, checkLeaveChange, checkWfhRequest, contains, isDayKey, overlaps, remainingParts, spanDays, todayKeyIST, workingDaysIn } from './wfh';

describe('day keys', () => {
  it('validates real calendar days only', () => {
    expect(isDayKey('2026-11-19')).toBe(true);
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('19-11-2026')).toBe(false);
    expect(isDayKey(null)).toBe(false);
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(spanDays({ from: '2026-11-19', to: '2026-11-19' })).toBe(1);
    expect(spanDays({ from: '2026-11-19', to: '2026-11-25' })).toBe(7);
  });
  it('takes the Indian calendar day, not the UTC one', () => {
    expect(todayKeyIST(new Date('2026-11-19T20:00:00Z'))).toBe('2026-11-20'); // 1:30 am the next day in India
    expect(todayKeyIST(new Date('2026-11-19T10:00:00Z'))).toBe('2026-11-19');
  });
  it('compares ranges', () => {
    expect(overlaps({ from: '2026-11-10', to: '2026-11-12' }, { from: '2026-11-12', to: '2026-11-14' })).toBe(true);
    expect(overlaps({ from: '2026-11-10', to: '2026-11-11' }, { from: '2026-11-12', to: '2026-11-14' })).toBe(false);
    expect(contains({ from: '2026-11-10', to: '2026-11-20' }, { from: '2026-11-12', to: '2026-11-14' })).toBe(true);
    expect(contains({ from: '2026-11-10', to: '2026-11-20' }, { from: '2026-11-09', to: '2026-11-14' })).toBe(false);
  });
});

describe('checkWfhRequest', () => {
  const today = '2026-11-19';
  it('accepts today and future days', () => {
    expect(checkWfhRequest({ from: today, to: today }, today)).toBeNull();
    expect(checkWfhRequest({ from: '2026-11-25', to: '2026-11-27' }, today)).toBeNull();
  });
  it('refuses the past, backwards ranges and very long ones', () => {
    expect(checkWfhRequest({ from: '2026-11-18', to: '2026-11-19' }, today)).toMatch(/today or later/);
    expect(checkWfhRequest({ from: '2026-11-22', to: '2026-11-21' }, today)).toMatch(/on or after/);
    expect(checkWfhRequest({ from: '2026-11-20', to: '2027-01-30' }, today)).toMatch(/at most 31/);
    expect(checkWfhRequest({ from: 'x', to: 'y' }, today)).toMatch(/Choose/);
  });
});

describe('checkLeaveChange', () => {
  const today = '2026-11-19';
  const leave = { from: '2026-11-21', to: '2026-11-25' };
  const started = { from: '2026-11-17', to: '2026-11-24' };

  it('lets days inside the leave be switched or released', () => {
    expect(checkLeaveChange('TO_WFH', leave, { from: '2026-11-22', to: '2026-11-23' }, today)).toBeNull();
    expect(checkLeaveChange('CANCEL_DAYS', leave, leave, today)).toBeNull();
  });
  it('refuses days outside the leave', () => {
    expect(checkLeaveChange('TO_WFH', leave, { from: '2026-11-24', to: '2026-11-27' }, today)).toMatch(/inside this leave/);
  });
  it('refuses days that are already past', () => {
    expect(checkLeaveChange('TO_WFH', started, { from: '2026-11-18', to: '2026-11-20' }, today)).toMatch(/today and later/);
    expect(checkLeaveChange('TO_WFH', started, { from: '2026-11-19', to: '2026-11-20' }, today)).toBeNull();
  });
  it('moves dates only for a leave that has not started', () => {
    expect(checkLeaveChange('CHANGE_DATES', leave, { from: '2026-11-28', to: '2026-11-30' }, today)).toBeNull();
    expect(checkLeaveChange('CHANGE_DATES', started, { from: '2026-11-28', to: '2026-11-30' }, today)).toMatch(/already started/);
    expect(checkLeaveChange('CHANGE_DATES', leave, leave, today)).toMatch(/same dates/);
    expect(checkLeaveChange('CHANGE_DATES', leave, { from: '2026-11-28', to: '2027-04-30' }, today)).toMatch(/too long/);
  });
});

describe('remainingParts', () => {
  const leave = { from: '2026-11-21', to: '2026-11-27' };
  it('keeps the part before and after the released days', () => {
    expect(remainingParts(leave, { from: '2026-11-23', to: '2026-11-24' })).toEqual([
      { from: '2026-11-21', to: '2026-11-22' }, { from: '2026-11-25', to: '2026-11-27' },
    ]);
  });
  it('keeps one part when the released days touch an end', () => {
    expect(remainingParts(leave, { from: '2026-11-21', to: '2026-11-23' })).toEqual([{ from: '2026-11-24', to: '2026-11-27' }]);
    expect(remainingParts(leave, { from: '2026-11-25', to: '2026-11-27' })).toEqual([{ from: '2026-11-21', to: '2026-11-24' }]);
  });
  it('leaves nothing when everything is released', () => {
    expect(remainingParts(leave, leave)).toEqual([]);
  });
});

describe('workingDaysIn', () => {
  it('counts Monday to Saturday and skips holidays', () => {
    // 2026-11-16 is a Monday; the 22nd is a Sunday
    expect(workingDaysIn({ from: '2026-11-16', to: '2026-11-22' })).toBe(6);
    expect(workingDaysIn({ from: '2026-11-16', to: '2026-11-22' }, new Set(['2026-11-18']))).toBe(5);
    expect(workingDaysIn({ from: '2026-11-22', to: '2026-11-22' })).toBe(0);
  });
});
