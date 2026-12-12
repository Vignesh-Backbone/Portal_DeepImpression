import { describe, it, expect } from 'vitest';
import { MAX_READ_CHARS, recentTurns, trimRead, viewUrl } from './beebi';

describe('viewUrl', () => {
  it('builds a known view with its fixed and allowed arguments', () => {
    expect(viewUrl('my_tasks', { dueRange: 'overdue', assigneeId: 'someone-else' })).toBe('/api/tasks?myTasks=true&limit=60&dueRange=overdue');
  });
  it('refuses an unknown view', () => expect(viewUrl('admin_users')).toBeNull());
  it('leaves out empty arguments', () => expect(viewUrl('top_performers', { period: ' ' })).toBe('/api/dashboard/top-performers'));
});

describe('trimRead', () => {
  it('drops pictures, empties and long text, and unwraps data', () => {
    const out = JSON.parse(trimRead({ data: { name: 'Asha', avatarUrl: 'x', note: '', list: [], text: 'a'.repeat(500) } }));
    expect(out).toEqual({ name: 'Asha', text: `${'a'.repeat(280)}…` });
  });
  it('keeps at most 40 rows', () => {
    const out = JSON.parse(trimRead(Array.from({ length: 50 }, (_, i) => ({ i }))));
    expect(out).toHaveLength(41);
  });
  it('caps the size', () => {
    const big = Array.from({ length: 40 }, () => ({ t: 'b'.repeat(270), u: 'c'.repeat(270) }));
    expect(trimRead(big).length).toBeLessThan(MAX_READ_CHARS + 60);
  });
});

describe('recentTurns', () => {
  it('keeps the last turns, starting with a question', () => {
    const t = Array.from({ length: 9 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', text: `m${i}` }));
    const r = recentTurns(t);
    expect(r[0].role).toBe('user');
    expect(r.length).toBeLessThanOrEqual(6);
    expect(r.at(-1)?.text).toBe('m8');
  });
});
