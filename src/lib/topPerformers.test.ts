import { describe, it, expect } from 'vitest';
import { boards, starPoints, teamTotals, toInr, top, type PerformerInput } from './topPerformers';

const p = (id: string, o: Partial<PerformerInput>): PerformerInput => ({
  id, name: id, avatarUrl: null, due: 0, dueDone: 0, completed: 0, onTime: 0, late: 0, minutes: 0, daysLogged: 0, valueInr: 0, wins: 0, momDone: 0, ...o,
});

describe('boards', () => {
  const people = [
    p('asha', { due: 10, dueDone: 9, completed: 9, onTime: 8, late: 1, minutes: 2400, daysLogged: 5, valueInr: 50000, wins: 2, momDone: 3 }),
    p('ravi', { due: 4, dueDone: 4, completed: 4, onTime: 4, late: 0, minutes: 3000, daysLogged: 6 }),
    p('neha', { due: 2, dueDone: 2, completed: 2, onTime: 2, late: 0 }),
    p('idle', {}),
  ];
  const b = boards(people, 1);
  it('ranks plan achieved, skipping people with too few planned tasks', () => {
    expect(b.plan.map((e) => e.id)).toEqual(['ravi', 'asha']);
    expect(b.plan[0].value).toBe(100);
  });
  it('ranks on time with a minimum of finished tasks', () => expect(b.onTime.map((e) => e.id)).toEqual(['ravi', 'asha']));
  it('leaves people with nothing off every board', () => expect(Object.values(b).flat().some((e) => e.id === 'idle')).toBe(false));
  it('ranks hours and brand value', () => { expect(b.hours[0].id).toBe('ravi'); expect(b.value.map((e) => e.id)).toEqual(['asha']); });
  it('gives the star to all-round work over hours alone', () => expect(b.star[0].id).toBe('asha'));
  it('shares a rank on a tie', () => {
    const t = boards([p('a', { minutes: 60, daysLogged: 1 }), p('b', { minutes: 60, daysLogged: 1 }), p('c', { minutes: 30, daysLogged: 1 })], 1).hours;
    expect(t.map((e) => e.rank)).toEqual([1, 1, 3]);
  });
  it('keeps the top five plus ties', () => {
    const many = Array.from({ length: 9 }, (_, i) => p(`x${i}`, { minutes: 100 - i * 10, daysLogged: 1 }));
    expect(top(boards(many, 1).hours)).toHaveLength(5);
  });
});

describe('points and totals', () => {
  it('scores a perfect week at 100', () => {
    expect(starPoints(p('a', { due: 5, dueDone: 5, onTime: 5, minutes: 2400, valueInr: 10, momDone: 5 }), { value: 10 }, 1)).toBe(100);
  });
  it('sums the team', () => {
    const t = teamTotals([p('a', { due: 4, dueDone: 2, onTime: 1, late: 1, valueInr: 100, wins: 1 }), p('b', { due: 4, dueDone: 4, onTime: 3 })]);
    expect(t).toMatchObject({ planPct: 75, onTimePct: 80, valueInr: 100, wins: 1 });
  });
  it('converts currencies roughly', () => { expect(toInr(100, 'AED')).toBe(2270); expect(toInr(5, 'XYZ')).toBe(0); });
});
