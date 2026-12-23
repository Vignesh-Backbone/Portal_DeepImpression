import { describe, expect, it } from 'vitest';
import { NOT_RANKED, dailyStrip, finishedAtFrom, ownersOf, periodRange, rankScores, scorePeople, wasOnTime, weekStart, type ScoreTask } from './taskScore';

// 06:00 UTC = 11:30 India time, safely inside the same India day
const at = (day: string, h = 6) => `${day}T${String(h).padStart(2, '0')}:00:00Z`;
const T = (o: Partial<ScoreTask> & { id: string }): ScoreTask => ({ status: 'TO_DO', dueDate: null, createdAt: at('2026-12-01'), completedAt: null, ownerIds: ['a'], ...o });
const people = [{ id: 'a', name: 'Anju', avatarUrl: null }, { id: 'b', name: 'Bala', avatarUrl: null }, { id: 'c', name: 'Chitra', avatarUrl: null }];
const today = '2026-12-10';

describe('owners', () => {
  it('counts the assignee and sharers, not people only offered it', () => {
    expect(ownersOf({ assigneeId: 'a', participants: [{ userId: 'b', kind: 'COLLABORATOR' }, { userId: 'c', kind: 'OFFEREE' }, { userId: 'a', kind: 'COLLABORATOR' }] })).toEqual(['a', 'b']);
    expect(ownersOf({ assigneeId: null })).toEqual([]);
  });
});

describe('when a task was finished', () => {
  it('takes the first finish, Done then Closed counts the Done', () => {
    expect(finishedAtFrom([{ at: at('2026-12-05'), status: 'DONE' }, { at: at('2026-12-07'), status: 'CLOSED' }], null)?.toISOString()).toBe(at('2026-12-05').replace('Z', '.000Z'));
  });
  it('a reopen resets it', () => {
    const ev = [{ at: at('2026-12-07'), status: 'DONE' }, { at: at('2026-12-03'), status: 'DONE' }, { at: at('2026-12-05'), status: 'IN_PROGRESS' }];
    expect(finishedAtFrom(ev, null)?.toISOString().slice(0, 10)).toBe('2026-12-07');
  });
  it('falls back when there is no history', () => {
    expect(finishedAtFrom([], at('2026-12-02'))?.toISOString().slice(0, 10)).toBe('2026-12-02');
    expect(finishedAtFrom([], null)).toBeNull();
  });
});

describe('on time', () => {
  it('compares India-time days', () => {
    // done 23:00 India time on the due day (17:30 UTC) is on time
    expect(wasOnTime({ status: 'DONE', dueDate: at('2026-12-05'), completedAt: '2026-12-05T17:30:00Z' })).toBe(true);
    // 00:30 India time next day (19:00 UTC) is late
    expect(wasOnTime({ status: 'DONE', dueDate: at('2026-12-05'), completedAt: '2026-12-05T19:00:00Z' })).toBe(false);
    expect(wasOnTime({ status: 'DONE', dueDate: null, completedAt: at('2026-12-05') })).toBeNull();
    expect(wasOnTime({ status: 'TO_DO', dueDate: at('2026-12-05'), completedAt: null })).toBeNull();
  });
});

describe('scoring people', () => {
  const tasks: ScoreTask[] = [
    // Anju: 3 due today, 2 done (1 on time today, 1 done early yesterday); 1 late completion; 1 overdue open
    T({ id: '1', dueDate: at(today), status: 'DONE', completedAt: at(today), createdAt: at('2026-12-08') }),
    T({ id: '2', dueDate: at(today), status: 'CLOSED', completedAt: at('2026-12-09'), createdAt: at('2026-12-08') }),
    T({ id: '3', dueDate: at(today) }),
    T({ id: '4', dueDate: at('2026-12-08'), status: 'DONE', completedAt: at(today), createdAt: at('2026-12-06') }),
    T({ id: '5', dueDate: at('2026-12-01') }),
    // Bala: shares task 6, finishes it on time today; and one with no due date
    T({ id: '6', dueDate: at(today), status: 'DONE', completedAt: at(today), ownerIds: ['a', 'b'], createdAt: at('2026-12-09') }),
    T({ id: '7', status: 'DONE', completedAt: at(today), ownerIds: ['b'], createdAt: at('2026-12-09') }),
    // somebody not on the list is ignored
    T({ id: '8', status: 'DONE', completedAt: at(today), ownerIds: ['zz'] }),
  ];

  it('counts today', () => {
    const rows = scorePeople(tasks, people, { from: today, to: today, today });
    const a = rows.find((r) => r.id === 'a')!;
    expect(a).toMatchObject({ due: 4, dueDone: 3, completionPct: 75, completed: 3, onTime: 2, late: 1, onTimePct: 67, overdueOpen: 1 });
    // closes: task1 2 days, task4 4 days, task6 1 day
    expect(a.avgDaysToClose).toBeCloseTo(2.3, 1);
    const b = rows.find((r) => r.id === 'b')!;
    expect(b).toMatchObject({ due: 1, dueDone: 1, completionPct: 100, completed: 2, onTime: 1, late: 0, onTimePct: 100, overdueOpen: 0 });
    const c = rows.find((r) => r.id === 'c')!;
    expect(c).toMatchObject({ due: 0, completionPct: null, onTimePct: null, avgDaysToClose: null, leading: false });
  });

  it('ranks by finished on time and flags the leaders', () => {
    const rows = scorePeople(tasks, people, { from: today, to: today, today });
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(rows.map((r) => r.leading)).toEqual([true, true, false]);
  });

  it('a wider period picks up yesterday', () => {
    const a = scorePeople(tasks, people, { from: '2026-12-09', to: today, today }).find((r) => r.id === 'a')!;
    expect(a.completed).toBe(4);
    expect(a.onTime).toBe(3);
  });
});

describe('ranking', () => {
  const base = { avatarUrl: null, due: 0, dueDone: 0, completionPct: null, late: 0, avgDaysToClose: null };
  it('ties share a rank, and only the top 3 with something on time lead', () => {
    const rows = rankScores([
      { ...base, id: '1', name: 'A', onTime: 5, onTimePct: 100, completed: 5, overdueOpen: 0 },
      { ...base, id: '2', name: 'B', onTime: 5, onTimePct: 100, completed: 5, overdueOpen: 0 },
      { ...base, id: '3', name: 'C', onTime: 5, onTimePct: 80, completed: 6, overdueOpen: 0 },
      { ...base, id: '4', name: 'D', onTime: 2, onTimePct: 100, completed: 2, overdueOpen: 0 },
      { ...base, id: '5', name: 'E', onTime: 0, onTimePct: null, completed: 0, overdueOpen: 0 },
    ]);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 4, 0]);   // nothing due, done or overdue: not ranked
    expect(rows.map((r) => r.leading)).toEqual([true, true, true, false, false]);
  });
});

describe('people with nothing to do, and shared parts', () => {
  it('someone with only overdue work ranks above no one idle, and idle people do not take up ranks', () => {
    const rows = scorePeople([T({ id: '1', dueDate: at('2026-12-01'), ownerIds: ['c'] })], people, { from: today, to: today, today });
    expect(rows.map((r) => [r.id, r.rank])).toEqual([['c', 1], ['a', 0], ['b', 0]]);
  });
  it('an open shared task is not overdue for the person who finished their part', () => {
    const t = T({ id: '1', dueDate: at('2026-12-09'), ownerIds: ['a', 'b'], partDoneIds: ['a'] });
    const rows = scorePeople([t], people, { from: '2026-12-09', to: today, today });
    expect(rows.find((r) => r.id === 'a')).toMatchObject({ due: 1, dueDone: 1, overdueOpen: 0, completed: 0 });
    expect(rows.find((r) => r.id === 'b')).toMatchObject({ due: 1, dueDone: 0, overdueOpen: 1 });
  });
});

describe('daily strip', () => {
  it('gives a cell per day per person', () => {
    const strip = dailyStrip([
      T({ id: '1', dueDate: at('2026-12-09'), status: 'DONE', completedAt: at('2026-12-09') }),
      T({ id: '2', dueDate: at('2026-12-09') }),
      T({ id: '3', dueDate: at('2026-12-10'), status: 'DONE', completedAt: at('2026-12-09') }),
    ], ['a', 'b'], ['2026-12-09', '2026-12-10']);
    expect(strip.a).toEqual([
      { day: '2026-12-09', due: 2, done: 1, completed: 2, pct: 50 },
      { day: '2026-12-10', due: 1, done: 1, completed: 0, pct: 100 },
    ]);
    expect(strip.b.every((c) => c.pct === null && c.due === 0)).toBe(true);
  });
});

describe('periods', () => {
  it('week starts on Monday', () => {
    expect(weekStart('2026-12-10')).toBe('2026-12-07'); // a Thursday
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
  });
  it('builds the ranges', () => {
    expect(periodRange('today', today)).toEqual({ from: today, to: today });
    expect(periodRange('week', today)).toEqual({ from: '2026-12-07', to: today });
    expect(periodRange('month', today)).toEqual({ from: '2026-12-01', to: today });
    expect(periodRange('custom', today, { from: '2026-12-05', to: '2026-11-20' })).toEqual({ from: '2026-11-20', to: '2026-12-05' });
    expect(periodRange('custom', today, { from: 'junk', to: null })).toEqual({ from: today, to: today });
    expect(periodRange('custom', today, { from: '2025-01-01', to: today }).from).toBe('2026-09-10');
  });
});

describe('NOT_RANKED', () => {
  it('leaves Vineeth, Anju and Prejith off the scoreboard, and nobody else', () => {
    expect([...NOT_RANKED].sort()).toEqual(['c493nlazeaubf233ra73l5a5o', 'cmx9vaffz0000qt851pq2qa1v', 'cmxfm3hf80001iz2wm4l2cweo']);
  });
});
