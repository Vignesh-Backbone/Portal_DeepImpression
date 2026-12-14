import { describe, expect, it } from 'vitest';
import { acceptMoves, moveNote, taskMailPrompt, type MailTask } from './taskMail';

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
