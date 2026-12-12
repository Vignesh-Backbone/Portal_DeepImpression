import { describe, it, expect } from 'vitest';
import { boards, starPoints, teamTotals, toInr, top, type PerformerInput } from './topPerformers';

const p = (id: string, o: Partial<PerformerInput>): PerformerInput => ({
  id, name: id, avatarUrl: null, due: 0, dueDone: 0, completed: 0, onTime: 0, late: 0, valueInr: 0, wins: 0, momDone: 0, ...o,
});

describe('boards', () => {
  const people = [
    p('asha', { due: 10, dueDone: 9, completed: 9, onTime: 8, late: 1, valueInr: 50000, wins: 2, momDone: 3 }),
    p('ravi', { due: 4, dueDone: 4, completed: 4, onTime: 4, late: 0 }),
    p('neha', { due: 2, dueDone: 2, completed: 2, onTime: 2, late: 0 }),
    p('idle', {}),
  ];
  const b = boards(people);
  it('ranks plan achieved, skipping people with too few planned tasks', () => {
    expect(b.plan.map((e) => e.id)).toEqual(['ravi', 'asha']);
    expect(b.plan[0].value).toBe(100);
  });
  it('ranks on time with a minimum of finished tasks', () => expect(b.onTime.map((e) => e.id)).toEqual(['ravi', 'asha']));
  it('leaves people with nothing off every board', () => expect(Object.values(b).flat().some((e) => e.id === 'idle')).toBe(false));
  it('ranks brand value and meeting actions', () => { expect(b.value.map((e) => e.id)).toEqual(['asha']); expect(b.mom.map((e) => e.id)).toEqual(['asha']); });
  it('has no hours board', () => expect('hours' in b).toBe(false));
  it('gives the star to all-round work', () => expect(b.star[0].id).toBe('asha'));
  it('shares a rank on a tie', () => {
    const t = boards([p('a', { momDone: 2 }), p('b', { momDone: 2 }), p('c', { momDone: 1 })]).mom;
    expect(t.map((e) => e.rank)).toEqual([1, 1, 3]);
  });
  it('keeps the top five plus ties', () => {
    const many = Array.from({ length: 9 }, (_, i) => p(`x${i}`, { momDone: 10 - i }));
    expect(top(boards(many).mom)).toHaveLength(5);
  });
});

describe('points and totals', () => {
  it('scores a perfect week at 100', () => {
    expect(starPoints(p('a', { due: 5, dueDone: 5, onTime: 5, valueInr: 10, momDone: 5 }), { value: 10 })).toBe(100);
  });
  it('sums the team', () => {
    const t = teamTotals([p('a', { due: 4, dueDone: 2, onTime: 1, late: 1, valueInr: 100, wins: 1 }), p('b', { due: 4, dueDone: 4, onTime: 3 })]);
    expect(t).toMatchObject({ planPct: 75, onTimePct: 80, valueInr: 100, wins: 1 });
  });
  it('converts currencies roughly', () => { expect(toInr(100, 'AED')).toBe(2270); expect(toInr(5, 'XYZ')).toBe(0); });
});
