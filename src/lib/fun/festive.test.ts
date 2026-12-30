import { describe, expect, it } from 'vitest';
import {
  cleanResolutions, countdownParts, dayOfYear, festiveState, festiveYear, newYearMoment,
  packResolutions, unpackResolutions, MAX_RESOLUTIONS, RESOLUTION_MAX,
} from './festive';

const ist = (s: string) => new Date(`${s}+05:30`);

describe('the season', () => {
  it('is off before 20 December and after January', () => {
    expect(festiveState(ist('2026-12-19T23:59:00'))).toBeNull();
    expect(festiveState(ist('2027-02-01T00:00:00'))).toBeNull();
    expect(festiveState(ist('2026-07-10T12:00:00'))).toBeNull();
  });
  it('is Christmas on 24, 25 and 26 December and a countdown around it', () => {
    expect(festiveState(ist('2026-12-20T09:00:00'))?.phase).toBe('countdown');
    expect(festiveState(ist('2026-12-24T00:00:00'))?.phase).toBe('christmas');
    expect(festiveState(ist('2026-12-25T10:00:00'))?.phase).toBe('christmas');
    expect(festiveState(ist('2026-12-26T23:59:00'))?.phase).toBe('christmas');
    expect(festiveState(ist('2026-12-27T00:00:00'))?.phase).toBe('countdown');
  });
  it('turns to the new year at midnight in India, not in UTC', () => {
    expect(festiveState(ist('2026-12-31T23:59:59'))?.phase).toBe('countdown');
    expect(festiveState(ist('2027-01-01T00:00:00'))?.phase).toBe('newyear');
    expect(festiveState(ist('2027-01-08T00:00:00'))?.phase).toBe('afterglow');
  });
  it('welcomes the same year in December and in January', () => {
    expect(festiveState(ist('2026-12-25T10:00:00'))?.year).toBe(2027);
    expect(festiveState(ist('2027-01-03T10:00:00'))?.year).toBe(2027);
    expect(festiveYear(ist('2027-06-01T10:00:00'))).toBe(2027);
    expect(festiveYear(ist('2027-12-01T10:00:00'))).toBe(2028);
  });
  it('never snows: the snowfall is switched off', () => {
    expect(festiveState(ist('2026-12-20T00:00:00'))?.snow).toBe(false);
    expect(festiveState(ist('2027-01-05T23:00:00'))?.snow).toBe(false);
    expect(festiveState(ist('2027-01-06T00:00:00'))?.snow).toBe(false);
  });
});

describe('the countdown', () => {
  it('splits the time left', () => {
    const left = newYearMoment(2027).getTime() - ist('2026-12-25T10:00:00').getTime();
    expect(countdownParts(left)).toEqual({ days: 6, hours: 14, minutes: 0, seconds: 0 });
  });
  it('stops at zero', () => {
    expect(countdownParts(-5000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
  it('counts the day of the year in India', () => {
    expect(dayOfYear(ist('2027-01-01T00:30:00'))).toBe(1);
    expect(dayOfYear(ist('2027-01-07T12:00:00'))).toBe(7);
  });
});

describe('resolutions', () => {
  it('drops blanks, trims and caps', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ text: `  goal   ${i} ` }));
    const out = cleanResolutions([{ text: '   ' }, ...many]);
    expect(out).toHaveLength(MAX_RESOLUTIONS);
    expect(out[0]).toEqual({ text: 'goal 0', shared: true, done: false });
    expect(cleanResolutions([{ text: 'x'.repeat(400) }])[0].text).toHaveLength(RESOLUTION_MAX);
  });
  it('keeps "only me" and "done" through storage', () => {
    const items = cleanResolutions([{ text: 'Read 12 books', shared: false, done: true }, { text: 'Run 5k' }]);
    expect(unpackResolutions(packResolutions(items))).toEqual(items);
  });
  it('reads broken storage as an empty list', () => {
    expect(unpackResolutions('not json')).toEqual([]);
    expect(unpackResolutions('{"t":"x"}')).toEqual([]);
    expect(unpackResolutions(null)).toEqual([]);
    expect(unpackResolutions('[{"t":5},{"t":"ok"}]')).toEqual([{ text: 'ok', shared: true, done: false }]);
  });
});
