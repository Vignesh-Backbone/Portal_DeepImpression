import { describe, expect, it } from 'vitest';
import { addDays, computeStreak, istDayKey, mondayOf, pixelLevel, questionForWeek, weekStrip, weeklyGoal } from './home';

describe('IST days', () => {
  it('uses India time for the day boundary', () => {
    expect(istDayKey(new Date('2026-11-09T18:29:00Z'))).toBe('2026-11-09');
    expect(istDayKey(new Date('2026-11-09T18:31:00Z'))).toBe('2026-11-10');
  });
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-11-09')).toBe('2026-11-09'); // Monday
    expect(mondayOf('2026-11-15')).toBe('2026-11-09'); // Sunday
    expect(mondayOf('2026-11-14')).toBe('2026-11-09'); // Saturday
  });
});

describe('streak', () => {
  const today = '2026-11-13'; // Friday
  it('counts working days in a row', () => {
    const done = new Set(['2026-11-13', '2026-11-12', '2026-11-11']);
    expect(computeStreak(done, new Set(), today)).toBe(3);
  });
  it('does not break because nothing is done yet today', () => {
    const done = new Set(['2026-11-12', '2026-11-11']);
    expect(computeStreak(done, new Set(), today)).toBe(2);
  });
  it('skips Sundays, holidays and leave', () => {
    // Fri 13 done, Thu 12 leave, Wed 11 done, Tue 10 holiday, Mon 9 done, Sun 8 skipped, Sat 7 done
    const done = new Set(['2026-11-13', '2026-11-11', '2026-11-09', '2026-11-07']);
    const off = new Set(['2026-11-12', '2026-11-10']);
    expect(computeStreak(done, off, today)).toBe(4);
  });
  it('breaks on a missed working day', () => {
    const done = new Set(['2026-11-13', '2026-11-11']);
    expect(computeStreak(done, new Set(), today)).toBe(1);
  });
  it('shows the week strip', () => {
    const strip = weekStrip(new Set(['2026-11-09']), new Set(['2026-11-10']), '2026-11-12');
    expect(strip.map((s) => s.state)).toEqual(['done', 'off', 'missed', 'today', 'ahead', 'ahead']);
    expect(strip[0].day).toBe('2026-11-09');
    expect(addDays(strip[0].day, 5)).toBe(strip[5].day);
  });
});

describe('Pixel', () => {
  it('sets a goal a little above recent weeks, at least 10', () => {
    expect(weeklyGoal([])).toBe(10);
    expect(weeklyGoal([20, 30, 25, 25])).toBe(28);
    expect(weeklyGoal([2, 3])).toBe(10);
  });
  it('grows with the share of the goal reached', () => {
    expect(pixelLevel(0, 40)).toBe(1);
    expect(pixelLevel(10, 40)).toBe(2);
    expect(pixelLevel(24, 40)).toBe(3);
    expect(pixelLevel(40, 40)).toBe(4);
  });
});

describe('this or that', () => {
  it('keeps one question all week and changes it next week', () => {
    const a = questionForWeek('2026-11-09');
    expect(questionForWeek('2026-11-09')).toEqual(a);
    expect(questionForWeek('2026-11-16')).not.toEqual(a);
  });
});
