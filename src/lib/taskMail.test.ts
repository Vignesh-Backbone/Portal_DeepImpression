import { describe, expect, it } from 'vitest';
import { acceptMoves, acceptNewTasks, moveNote, taskMailPrompt, type MailTask } from './taskMail';

const tasks: MailTask[] = [
  { id: 't1', humanId: 'TASK-071', title: 'Send the Bosch D2C proposal', status: 'TO_DO' },
  { id: 't2', humanId: 'TASK-095', title: 'Send the Salpido details to Paras', status: 'CLIENT_REVIEW' },
  { id: 't3', humanId: 'TASK-100', title: 'Set up automations', status: 'IN_PROGRESS' },
];
const mail = 'Proposal: Bosch D2C Warehousing. Hi Shishir, Please find attached our proposal for managing Bosch\'s D2C fulfilment end to end.';

describe('acceptMoves', () => {
  it('takes a sure forward move with evidence from the mail', () => {
    const r = acceptMoves({ moves: [{ taskId: 't1', status: 'DONE', sure: true, evidence: 'Please find attached our proposal for managing Bosch\'s D2C fulfilment' }] }, tasks, mail);
    expect(r).toEqual([{ taskId: 't1', status: 'DONE', evidence: 'Please find attached our proposal for managing Bosch\'s D2C fulfilment' }]);
  });
  it('drops unsure moves, unknown tasks, backward moves and Closed', () => {
    const ev = 'Please find attached our proposal';
    expect(acceptMoves({ moves: [
      { taskId: 't1', status: 'DONE', sure: false, evidence: ev },
      { taskId: 'nope', status: 'DONE', sure: true, evidence: ev },
      { taskId: 't2', status: 'IN_PROGRESS', sure: true, evidence: ev },
      { taskId: 't3', status: 'CLOSED', sure: true, evidence: ev },
      { taskId: 't3', status: 'IN_PROGRESS', sure: true, evidence: ev },
    ] }, tasks, mail)).toEqual([]);
  });
  it('drops evidence the mail does not contain', () => {
    expect(acceptMoves({ moves: [{ taskId: 't1', status: 'DONE', sure: true, evidence: 'We have signed the agreement today' }] }, tasks, mail)).toEqual([]);
  });
  it('keeps the furthest move per task and survives junk', () => {
    const ev = 'Hi Shishir, Please find attached';
    expect(acceptMoves({ moves: [{ taskId: 't1', status: 'IN_PROGRESS', sure: true, evidence: ev }, { taskId: 't1', status: 'CLIENT_REVIEW', sure: true, evidence: ev }] }, tasks, mail)[0].status).toBe('CLIENT_REVIEW');
    expect(acceptMoves(null, tasks, mail)).toEqual([]);
    expect(acceptMoves({ moves: 'x' }, tasks, mail)).toEqual([]);
  });
});

describe('prompt and note', () => {
  it('lists the tasks with ids', () => {
    const p = taskMailPrompt({ subject: 'Proposal', fromName: 'Vineeth', to: 'a@b.com', cc: 'info@backboneindia.com', at: new Date('2026-12-12T10:09:32Z'), body: mail }, tasks);
    expect(p).toContain('id t1 (TASK-071)');
    expect(p).toContain('Cc: info@backboneindia.com');
  });
  it('says where it moved from and why', () => {
    const n = moveNote({ taskId: 't1', status: 'DONE', evidence: 'attached our proposal' }, 'TO_DO', { subject: 'Proposal: Bosch', at: new Date('2026-12-12T10:09:32Z') });
    expect(n).toMatch(/^Moved from To Do to Done by Desk, from the mail "Proposal: Bosch"/);
    expect(n).toContain('move it back');
  });
});

describe('acceptNewTasks', () => {
  const team = [{ id: 'u1', email: 'anju@backboneindia.com' }, { id: 'u2', email: 'vineeth@backboneindia.com' }];
  const brands = ['Fulva', 'Double Horse'];
  const mailText = 'Hi Anju, please share the Fulva A+ content by Friday. Thanks';
  const base = { title: 'Share Fulva A+ content', owner: 'anju@backboneindia.com', brand: 'Fulva', due: '2026-12-18', sure: true, evidence: 'please share the Fulva A+ content by Friday' };
  const now = new Date('2026-12-15T06:00:00Z');
  it('keeps a sure task for a team member and a known brand, with its due date', () => {
    const r = acceptNewTasks({ new_tasks: [base] }, { team, brands, mailText, openTitles: new Map(), now });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ ownerId: 'u1', brand: 'Fulva', title: 'Share Fulva A+ content' });
    expect(r[0].due?.toISOString()).toBe('2026-12-18T12:30:00.000Z');
  });
  it('drops unsure, unknown owner, unknown brand, made-up evidence and duplicates of open tasks', () => {
    const ctx = { team, brands, mailText, openTitles: new Map([['u1', ['share fulva A+ content']]]), now };
    expect(acceptNewTasks({ new_tasks: [{ ...base, sure: false }] }, { ...ctx, openTitles: new Map() })).toEqual([]);
    expect(acceptNewTasks({ new_tasks: [{ ...base, owner: 'x@y.com' }] }, { ...ctx, openTitles: new Map() })).toEqual([]);
    expect(acceptNewTasks({ new_tasks: [{ ...base, brand: 'Boat' }] }, { ...ctx, openTitles: new Map() })).toEqual([]);
    expect(acceptNewTasks({ new_tasks: [{ ...base, evidence: 'send the invoice today please' }] }, { ...ctx, openTitles: new Map() })).toEqual([]);
    expect(acceptNewTasks({ new_tasks: [base] }, ctx)).toEqual([]);
    expect(acceptNewTasks(null, ctx)).toEqual([]);
  });
});
