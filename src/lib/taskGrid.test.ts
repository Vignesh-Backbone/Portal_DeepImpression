import { describe, expect, it } from 'vitest';
import { buildTaskGrid, isOverdue, NOBODY, type GridTask } from './taskGrid';

const P = (id: string, name: string) => ({ id, name, avatarUrl: null });
const T = (o: Partial<GridTask> & { id: string }): GridTask => ({ humanId: `TASK-${o.id}`, title: o.id, status: 'TO_DO', ...o });
const today = '2026-12-09';

describe('team task grid', () => {
  const tasks = [
    T({ id: '1', assignee: P('k', 'Keerthi'), client: { id: 'sal', name: 'Salpido' }, dueDate: '2026-12-10T06:00:00Z' }),
    T({ id: '2', assignee: P('v', 'Veeresh'), client: { id: 'ful', name: 'Fulva' }, dueDate: '2026-12-08T06:00:00Z' }),
    T({ id: '3', assignee: P('v', 'Veeresh'), client: { id: 'ful', name: 'Fulva' }, dueDate: '2026-12-07T06:00:00Z' }),
    T({ id: '4', assignee: P('v', 'Veeresh'), client: { id: 'ful', name: 'Fulva' }, status: 'DONE' }),
    T({ id: '5', client: { id: 'sal', name: 'Salpido' } }),
    T({ id: '6', assignee: P('k', 'Keerthi'), project: { id: 'x', name: 'Internal' }, participants: [{ userId: 'v', kind: 'COLLABORATOR', user: P('v', 'Veeresh') }, { userId: 'z', kind: 'OFFEREE', user: P('z', 'Zed') }] }),
  ];
  const g = buildTaskGrid(tasks, today);

  it('puts people across and brands down, by name, with unassigned last', () => {
    expect(g.people.map((p) => p.name)).toEqual(['Keerthi', 'Veeresh', 'Unassigned']);
    expect(g.brands.map((b) => b.name)).toEqual(['Fulva', 'Internal', 'Salpido']);
  });
  it('leaves finished tasks out and counts overdue ones', () => {
    expect(g.total).toBe(5);
    expect(g.overdue).toBe(2);
    expect(g.people.find((p) => p.id === 'v')).toMatchObject({ open: 3, overdue: 2 });
    expect(g.brands.find((b) => b.id === 'ful')).toMatchObject({ open: 2, overdue: 2 });
  });
  it('fills each cell, earliest due first', () => {
    expect(g.cell('ful', 'v').map((t) => t.id)).toEqual(['3', '2']);
    expect(g.cell('sal', 'k').map((t) => t.id)).toEqual(['1']);
    expect(g.cell('sal', NOBODY).map((t) => t.id)).toEqual(['5']);
    expect(g.cell('ful', 'k')).toEqual([]);
  });
  it('shows a shared task under everyone doing it, but not under someone only offered it', () => {
    expect(g.cell('p:x', 'k').map((t) => t.id)).toEqual(['6']);
    expect(g.cell('p:x', 'v').map((t) => t.id)).toEqual(['6']);
    expect(g.people.some((p) => p.id === 'z')).toBe(false);
  });
  it('treats a task due today as not overdue', () => {
    expect(isOverdue(T({ id: 'a', dueDate: '2026-12-09T03:00:00Z' }), today)).toBe(false);
    expect(isOverdue(T({ id: 'b', dueDate: '2026-12-08T03:00:00Z' }), today)).toBe(true);
  });
});
