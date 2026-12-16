import { describe, it, expect } from 'vitest';
import { canViewTask, isOnTask, taskVisibilityFilter, type TaskViewer } from './taskVisibility';
import { seesTeamTasks } from '@/lib/seesAll';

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

describe('team tasks', () => {
  it('is open to Vineeth, Arun, Anju and Waseem, and to admins, and to no one else', () => {
    for (const id of ['cmx9vaffz0000qt851pq2qa1v', 'cbsdang7pee2e9bgyb6iohs97', 'c493nlazeaubf233ra73l5a5o', 'ctyoulvxxqoct8mrrpau0zcu8']) expect(seesTeamTasks({ id, role: 'EMPLOYEE' })).toBe(true);
    expect(seesTeamTasks({ id: 'x', role: 'ADMIN' })).toBe(true);
    expect(seesTeamTasks({ id: 'c0dg1ay4u4hawddsaoa02hypp', role: 'EMPLOYEE' })).toBe(false); expect(seesTeamTasks(null)).toBe(false);
  });
  it('leaves out what the person does themselves, but keeps what they gave to others and what no one has', () => {
    expect(isOnTask(task({ assigneeId: 'me' }), 'me')).toBe(true); expect(isOnTask(task({ participants: [{ userId: 'me' }] }), 'me')).toBe(true);
    expect(isOnTask(task({ reporterId: 'me' }), 'me')).toBe(false); expect(isOnTask(task({ assigneeId: null }), 'me')).toBe(false);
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
