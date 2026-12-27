import { describe, expect, it } from 'vitest';
import type { ScoreTask } from '@/lib/taskScore';
import { STAR_JUDGES, brandShare, competes, confirmProblem, dataPace, monthBefore, monthEnd, monthTasks, scoreStars, type StarInput } from './starOfMonth';

const P = (id: string, o: Partial<StarInput> = {}): StarInput => ({ id, name: id, avatarUrl: null, brands: [], due: 10, dueDone: 10, onTime: 10, late: 0, overdue: 0, brandWins: 0, brandValue: 0, ownWins: 0, datesMoved: 0, ...o });

describe('points', () => {
  it('a perfect month is 100', () => {
    expect(scoreStars([P('a', { brands: [{ name: 'X', share: 1.4, pace: 1 }], brandWins: 2, brandValue: 5000, ownWins: 2 })])[0]).toMatchObject({ rank: 1, points: { target: 50, onTime: 30, brandWins: 12, ownWins: 8, total: 100 } });
  });
  it('KAM brands count the same, against the days gone, and no plan is 0', () => {
    expect(brandShare({ name: 'X', share: 0.25, pace: 0.5 })).toBe(0.5);
    const r = scoreStars([P('k', { brands: [{ name: 'X', share: 0.5, pace: 0.5 }, { name: 'Y', share: null, pace: 0.5 }] })])[0];
    expect(r.points.target).toBe(25); expect(r.why).toContain('1 with no plan entered');
  });
  it('days with no sales figures yet are not held against a KAM', () => {
    expect(['2026-12-30', '2027-01-15', '2027-01-29', '2027-02-04'].map((d) => dataPace(d, '2027-01-01', '2027-01-31'))).toEqual([0, 15 / 31, 29 / 31, 1]);
  });
  it('overdue work pulls the on-time points down', () => {
    expect(scoreStars([P('v', { due: 22, dueDone: 1, onTime: 1, overdue: 21 })])[0].points).toMatchObject({ target: 2.3, onTime: 1.4 });
  });
  it('needs 5 tasks due, and a tie goes to fewer overdue', () => {
    const r = scoreStars([P('few', { due: 4, dueDone: 4 }), P('b', { due: 10, dueDone: 8, onTime: 6, late: 2, overdue: 2 }), P('c', { due: 10, dueDone: 8, onTime: 6, late: 3, overdue: 1 })]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['c', 1], ['b', 2], ['few', 0]]);
  });
  it('brand wins: half for how many, half for value against the best', () => {
    const r = scoreStars([P('a', { brandWins: 1, brandValue: 10000 }), P('b', { brandWins: 2, brandValue: 5000 })]);
    expect(r.map((x) => x.points.brandWins)).toEqual([9, 9]);
  });
});

describe('a month of tasks', () => {
  const t = (id: string, due: string, done?: string, o: Partial<ScoreTask> = {}): ScoreTask => ({ id, status: done ? 'DONE' : 'TO_DO', dueDate: `${due}T12:30:00Z`, createdAt: '2027-01-01T05:00:00Z', completedAt: done ? `${done}T05:00:00Z` : null, ownerIds: ['a'], ...o });
  it('counts finished, late and overdue, and leaves out what is not due yet', () => {
    const list = [t('1', '2027-01-05', '2027-01-05'), t('2', '2027-01-06', '2027-01-08'), t('3', '2027-01-09'), t('4', '2027-01-10'), t('5', '2027-01-20'), t('6', '2027-01-25', '2027-01-09')];
    expect(monthTasks(list, 'a', '2027-01-01', '2027-01-31', '2027-01-10')).toEqual({ due: 4, dueDone: 3, onTime: 2, late: 1, overdue: 1 });
  });
  it('work finished after the month closed does not rewrite it', () => {
    expect(monthTasks([t('1', '2027-01-30', '2027-02-02')], 'a', '2027-01-01', '2027-01-31', '2027-02-03')).toEqual({ due: 1, dueDone: 0, onTime: 0, late: 0, overdue: 1 });
  });
  it('a shared task is done for the person whose part is done', () => {
    expect(monthTasks([t('1', '2027-01-05', undefined, { partDoneIds: ['a'] })], 'a', '2027-01-01', '2027-01-31', '2027-01-10')).toMatchObject({ due: 1, dueDone: 1, overdue: 0 });
  });
});

describe('who competes and who confirms', () => {
  it('leaves out the judges and Management', () => {
    expect(competes({ id: [...STAR_JUDGES][0] })).toBe(false); expect(competes({ id: 'p', department: 'Management' })).toBe(false); expect(competes({ id: 'k', department: null })).toBe(true);
  });
  it('confirms only a finished real month, once, with a reason for anyone but the top', () => {
    const scores = scoreStars([P('a'), P('b', { onTime: 5, late: 5 })]), ok = { month: '2027-01', today: '2027-02-01', winnerId: 'a', reason: '', scores, already: false };
    expect(confirmProblem(ok)).toBeNull();
    for (const bad of [{ already: true }, { month: '2026-12' }, { today: '2027-01-31' }, { winnerId: 'z' }, { winnerId: 'b' }]) expect(confirmProblem({ ...ok, ...bad }), JSON.stringify(bad)).toBeTruthy();
    expect(confirmProblem({ ...ok, winnerId: 'b', reason: 'Saved a big client' })).toBeNull();
    expect(monthEnd('2027-02')).toBe('2027-02-28'); expect(monthBefore('2027-01')).toBe('2026-12');
  });
});
