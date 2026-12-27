import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishComment, finishSteps, planTaskFinish } from './taskCloseLoop';
import { registerMcpTools } from './mcpTools';

describe('planTaskFinish', () => {
  it('admin work lands in Done, everyone else goes to Internal Review', () => {
    expect(planTaskFinish({ status: 'TO_DO' }, { role: 'ADMIN' })).toEqual({ kind: 'status', to: 'DONE' });
    expect(planTaskFinish({ status: 'IN_PROGRESS' }, { role: 'EMPLOYEE' })).toEqual({ kind: 'status', to: 'INTERNAL_REVIEW' });
    expect(planTaskFinish({ status: 'TO_DO' }, {})).toEqual({ kind: 'status', to: 'INTERNAL_REVIEW' });
  });
  it('never moves a task backward', () => {
    expect(planTaskFinish({ status: 'CLIENT_REVIEW' }, { role: 'EMPLOYEE' }).kind).toBe('none');
    expect(planTaskFinish({ status: 'DONE' }, { role: 'ADMIN' }).kind).toBe('none');
    expect(planTaskFinish({ status: 'CLOSED' }, { role: 'ADMIN' }).kind).toBe('stop');
  });
  it('honours an asked-for stage', () => {
    expect(planTaskFinish({ status: 'TO_DO' }, { role: 'ADMIN' }, 'CLIENT_REVIEW')).toEqual({ kind: 'status', to: 'CLIENT_REVIEW' });
  });
  it('shared work ticks only the caller\'s part; an open offer must be accepted first', () => {
    const people = [{ userId: 'a', kind: 'COLLABORATOR', partDone: false }, { userId: 'b', kind: 'COLLABORATOR', partDone: true }];
    expect(planTaskFinish({ status: 'IN_PROGRESS', assignMode: 'TOGETHER', participants: people }, { id: 'a', role: 'ADMIN' })).toEqual({ kind: 'part' });
    expect(planTaskFinish({ status: 'IN_PROGRESS', assignMode: 'TOGETHER', participants: people }, { id: 'b' }).kind).toBe('none');
    expect(planTaskFinish({ status: 'TO_DO', assignMode: 'OFFER', assigneeId: null }, { role: 'ADMIN' }).kind).toBe('stop');
  });
  it('writes the note with the output link', () => {
    expect(finishComment(' Built the workflow ', 'https://x.test/a')).toBe('Done through Claude: Built the workflow\nOutput: https://x.test/a');
  });
});

type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>;
function tool(user?: { id: string; role: string }) {
  const tools = new Map<string, Handler>();
  const server = { tool: (name: string, ...rest: unknown[]) => { tools.set(name, rest[rest.length - 1] as Handler); } };
  registerMcpTools(server as never, { baseUrl: 'https://desk.test', token: 't', user });
  return tools.get('finish_task_work')!;
}
const calls: { method: string; url: string; body: unknown }[] = [];
function mockFetch(task: Record<string, unknown>) {
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const data = method === 'GET' ? (url.includes('?humanId=') ? [task] : task) : { ok: true };
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe('finish_task_work tool', () => {
  it('finds the task by its number, posts the note and moves an admin\'s task to Done', async () => {
    mockFetch({ id: 'abc', humanId: 'TASK-566', title: 'T', status: 'TO_DO' });
    const res = await tool({ id: 'u1', role: 'ADMIN' })({ id: 'task-566', summary: 'Built it', link: 'https://x.test/a' });
    expect(res.isError).toBeUndefined();
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://desk.test', '')}`)).toEqual([
      'GET /api/tasks?humanId=TASK-566', 'POST /api/tasks/abc/comments', 'PATCH /api/tasks/abc',
    ]);
    expect(calls[2].body).toEqual({ status: 'DONE' });
    expect(JSON.parse(res.content[0].text).movedTo).toBe('Done');
  });
  it('a team member\'s task goes to Internal Review', async () => {
    mockFetch({ id: 'abc', humanId: 'TASK-1', title: 'T', status: 'IN_PROGRESS' });
    await tool({ id: 'u2', role: 'EMPLOYEE' })({ id: 'abc', summary: 'Done' });
    expect(calls[0].url).toBe('https://desk.test/api/tasks/abc');
    expect(calls[2].body).toEqual({ status: 'INTERNAL_REVIEW' });
  });
  it('a team member never skips a stage: To Do goes through In Progress', async () => {
    expect(finishSteps('TO_DO', 'INTERNAL_REVIEW', false)).toEqual(['IN_PROGRESS', 'INTERNAL_REVIEW']);
    expect(finishSteps('TO_DO', 'DONE', true)).toEqual(['DONE']);
    mockFetch({ id: 'abc', humanId: 'TASK-1', title: 'T', status: 'TO_DO' });
    const res = await tool({ id: 'u2', role: 'EMPLOYEE' })({ id: 'abc', summary: 'Done' });
    expect(calls.slice(2).map((c) => c.body)).toEqual([{ status: 'IN_PROGRESS' }, { status: 'INTERNAL_REVIEW' }]);
    expect(JSON.parse(res.content[0].text).movedTo).toBe('Internal Review');
  });
  it('a closed task is left alone: no note, no move', async () => {
    mockFetch({ id: 'abc', humanId: 'TASK-1', title: 'T', status: 'CLOSED' });
    const res = await tool({ id: 'u1', role: 'ADMIN' })({ id: 'abc', summary: 'Done' });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
