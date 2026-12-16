import { describe, expect, it } from 'vitest';
import { finishFromHistory, finishStamp, startOfTodayIST } from './taskFinish';

const at = new Date('2026-12-16T05:00:00Z');
describe('finishStamp', () => {
  it('records who finished a task and when', () => {
    expect(finishStamp('IN_PROGRESS', 'DONE', 'u1', at)).toEqual({ doneAt: at, doneById: 'u1' });
    expect(finishStamp('TO_DO', 'CLOSED', 'u1', at)).toEqual({ doneAt: at, doneById: 'u1' });
  });
  it('keeps the Done date when a done task is closed, and clears it when work starts again', () => {
    expect(finishStamp('DONE', 'CLOSED', 'u2', at)).toEqual({});
    expect(finishStamp('DONE', 'IN_PROGRESS', 'u2', at)).toEqual({ doneAt: null, doneById: null });
  });
  it('does nothing when the status does not change', () => {
    expect(finishStamp('TO_DO', undefined, 'u1', at)).toEqual({});
    expect(finishStamp('TO_DO', 'IN_PROGRESS', 'u1', at)).toEqual({});
  });
});

describe('startOfTodayIST', () => {
  it('is midnight in India, so a task due today is not overdue', () => {
    expect(startOfTodayIST(new Date('2026-12-16T15:00:00Z')).toISOString()).toBe('2026-12-15T18:30:00.000Z');
    expect(startOfTodayIST(new Date('2026-12-16T19:00:00Z')).toISOString()).toBe('2026-12-16T18:30:00.000Z');
  });
});

describe('finishFromHistory', () => {
  const t = { status: 'DONE', assigneeId: 'a', closedAt: null, closedById: null, updatedAt: new Date('2026-12-15T10:00:00Z') };
  it('takes the date and person from the history', () => {
    const d = new Date('2026-12-12T10:00:00Z');
    expect(finishFromHistory(t, [{ at: d, status: 'DONE', actorId: 'b' }])).toEqual({ doneAt: d, doneById: 'b' });
  });
  it('falls back to the last change and the assignee, and skips open tasks', () => {
    expect(finishFromHistory(t, [])).toEqual({ doneAt: t.updatedAt, doneById: 'a' });
    expect(finishFromHistory({ ...t, status: 'TO_DO' }, [])).toBeNull();
  });
});
