import { describe, it, expect } from 'vitest';
import { buildAction, type BeebiAction } from './beebiActions';

const task = { id: 't1', label: 'TASK-134 · Reply to PO' };
const today = '2026-12-12';
const ok = (r: BeebiAction | string) => { if (typeof r === 'string') throw new Error(r); return r; };

describe('buildAction', () => {
  it('changes a status with a PATCH to that task only', () => {
    const a = ok(buildAction('task_status', { status: 'DONE' }, { task }, today));
    expect(a).toMatchObject({ method: 'PATCH', path: '/api/tasks/t1', body: { status: 'DONE' } });
  });
  it('needs the time spent to close', () => {
    expect(typeof buildAction('task_status', { status: 'CLOSED' }, { task }, today)).toBe('string');
    expect(ok(buildAction('task_status', { status: 'CLOSED', actualMinutes: 90 }, { task }, today)).body).toEqual({ status: 'CLOSED', actualMinutes: 90 });
  });
  it('refuses an unknown task, status or kind', () => {
    expect(typeof buildAction('task_status', { status: 'DONE' }, { task: null }, today)).toBe('string');
    expect(typeof buildAction('task_status', { status: 'DELETED' }, { task }, today)).toBe('string');
    expect(typeof buildAction('delete_task', {}, { task }, today)).toBe('string');
  });
  it('builds a comment in Desk\'s rich format', () => {
    const a = ok(buildAction('task_comment', { text: 'Sent the reply' }, { task }, today));
    expect(a.path).toBe('/api/tasks/t1/comments');
    expect(a.body).toMatchObject({ bodyText: 'Sent the reply', mentionedUserIds: [] });
  });
  it('creates a task with brand, owner and effort split into hours and minutes', () => {
    const a = ok(buildAction('create_task', { title: 'Reply to PO 12043', estimatedMinutes: 90, dueDate: '2026-12-15' },
      { client: { id: 'c1', name: 'Sri Krishna Sweets' }, person: { id: 'u2', name: 'Afaq' } }, today));
    expect(a.body).toEqual({ title: 'Reply to PO 12043', clientId: 'c1', priority: 'P2', estimatedHours: 1, estimatedMinutes: 30, assigneeId: 'u2', dueDate: '2026-12-15' });
  });
  it('asks for effort and brand before creating a task', () => {
    expect(typeof buildAction('create_task', { title: 'x', estimatedMinutes: 30 }, {}, today)).toBe('string');
    expect(typeof buildAction('create_task', { title: 'x' }, { client: { id: 'c1', name: 'B' } }, today)).toBe('string');
  });
  it('applies leave for future dates with a real reason', () => {
    const a = ok(buildAction('apply_leave', { fromDate: '2027-01-05', reason: 'Family function at home' }, {}, today));
    expect(a.body).toEqual({ leaveType: 'CASUAL', fromDate: '2027-01-05', toDate: '2027-01-05', reason: 'Family function at home' });
    expect(typeof buildAction('apply_leave', { fromDate: '2026-12-20', reason: 'Family function at home' }, {}, today)).toBe('string');
    expect(ok(buildAction('apply_leave', { leaveType: 'LOP', fromDate: '2026-12-20', reason: 'Family function at home' }, {}, today)).body).toMatchObject({ leaveType: 'LOP' });
    expect(typeof buildAction('apply_leave', { fromDate: '2026-12-01', reason: 'Family function at home' }, {}, today)).toBe('string');
    expect(typeof buildAction('apply_leave', { fromDate: '2026-12-20', reason: 'short' }, {}, today)).toBe('string');
  });
});
