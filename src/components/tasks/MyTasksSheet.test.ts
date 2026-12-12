import { describe, it, expect } from 'vitest';
import { sortMyTasks } from './MyTasksSheet';

describe('sortMyTasks', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  it('puts overdue first, then soonest due, then no date; priority breaks ties', () => {
    const tasks = [
      { id: 'none', dueDate: null, priority: 'P0' },
      { id: 'later', dueDate: new Date('2026-12-20T00:00:00Z'), priority: 'P2' },
      { id: 'lateP2', dueDate: new Date('2026-12-08T00:00:00Z'), priority: 'P2' },
      { id: 'lateP1', dueDate: new Date('2026-12-08T00:00:00Z'), priority: 'P1' },
      { id: 'soon', dueDate: new Date('2026-12-13T00:00:00Z'), priority: 'P3' },
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(sortMyTasks(tasks as any, now).map((t: any) => t.id)).toEqual(['lateP1', 'lateP2', 'soon', 'later', 'none']);
  });
});
