import { describe, it, expect } from 'vitest';
import { canViewTask, taskVisibilityFilter, type TaskViewer } from './taskVisibility';

const kam = (over: Partial<TaskViewer> = {}): TaskViewer => ({ id: 'me', role: 'EMPLOYEE', all: false, reports: [], clients: [], ...over });
const task = (over: Partial<{ isPrivate: boolean; assigneeId: string | null; reporterId: string; clientId: string; participants: { userId: string }[] }> = {}) =>
  ({ isPrivate: false, assigneeId: 'other', reporterId: 'boss', clientId: 'c1', ...over });

describe('canViewTask', () => {
  it('hides another KAM\'s task, public or not', () => {
    expect(canViewTask(task(), kam())).toBe(false);
  });
  it('shows a task they are assigned, reported or share', () => {
    expect(canViewTask(task({ assigneeId: 'me' }), kam())).toBe(true);
    expect(canViewTask(task({ reporterId: 'me' }), kam())).toBe(true);
    expect(canViewTask(task({ participants: [{ userId: 'me' }] }), kam())).toBe(true);
  });
  it('shows the tasks of people reporting to them and of the clients they lead, but not private ones', () => {
    expect(canViewTask(task(), kam({ reports: ['other'] }))).toBe(true);
    expect(canViewTask(task(), kam({ clients: ['c1'] }))).toBe(true);
    expect(canViewTask(task({ isPrivate: true }), kam({ reports: ['other'], clients: ['c1'] }))).toBe(false);
  });
  it('lets Admins see everything and Arun every task that is not private', () => {
    expect(canViewTask(task({ isPrivate: true }), kam({ role: 'ADMIN' }))).toBe(true);
    expect(canViewTask(task(), kam({ all: true }))).toBe(true);
    expect(canViewTask(task({ isPrivate: true }), kam({ all: true }))).toBe(false);
  });
});

describe('taskVisibilityFilter', () => {
  it('applies no filter for Admins and the people who see all', () => {
    expect(taskVisibilityFilter(kam({ role: 'ADMIN' }))).toEqual({});
    expect(taskVisibilityFilter(kam({ all: true })).OR).toContainEqual({ isPrivate: { not: true } });
  });
  it('scopes everyone else to their own tasks, their reports\' and their clients\'', () => {
    expect(taskVisibilityFilter(kam())).toEqual({ OR: [{ assigneeId: 'me' }, { reporterId: 'me' }, { participants: { some: { userId: 'me' } } }] });
    expect(taskVisibilityFilter(kam({ reports: ['r'], clients: ['c'] })).OR).toHaveLength(5);
  });
});
