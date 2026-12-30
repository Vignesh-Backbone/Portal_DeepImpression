import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
import { autoEntries, fitForBrand, type DoneTask } from './clientWorkAuto';

const t = (id: string, over: Partial<DoneTask> = {}): DoneTask => ({
  id, humanId: `TASK-${id}`, title: 'Fix the listing images', itemType: 'TASK', actualMinutes: 45,
  doneAt: new Date('2026-12-27T20:00:00Z'), closedAt: null, updatedAt: new Date('2026-12-28T05:00:00Z'),
  assignee: { id: 'u1', name: 'Keerthi', department: 'Key Accounts' }, ...over,
});

describe('finished tasks become work for the brand', () => {
  it('one entry per finished task, on the India day it was finished, under the doer\'s team', () => {
    const [e] = autoEntries([t('1')], new Set());
    expect(e).toMatchObject({ id: 'task_1', taskId: '1', date: '2026-12-28', title: 'Fix the listing images', team: 'ACCOUNT', job: 'Other account work', minutes: 45, doneById: 'u1', doneByName: 'Keerthi' });
    expect(e.sourceNote).toContain('TASK-1');
  });
  it('an operations claim goes under claims', () => {
    expect(autoEntries([t('2', { title: 'Raise reimbursement claim for lost units', assignee: { id: 'u2', name: 'Waseem', department: 'Operations' } })], new Set())[0])
      .toMatchObject({ team: 'OPERATIONS', job: 'Claims and reimbursements' });
  });
  it('leaves out tasks already on the record (also removed ones), bugs and tasks nobody owned', () => {
    const made = autoEntries([t('1'), t('2', { itemType: 'BUG' }), t('3', { assignee: null }), t('4')], new Set(['1']));
    expect(made.map((e) => e.taskId)).toEqual(['4']);
  });
  it('uses the closing or last-change day when the finish time was not stamped', () => {
    expect(autoEntries([t('5', { doneAt: null, closedAt: new Date('2026-12-20T06:00:00Z') })], new Set())[0].date).toBe('2026-12-20');
    expect(autoEntries([t('6', { doneAt: null })], new Set())[0].date).toBe('2026-12-28');
  });
  it('keeps machine-made and inside-Backbone titles away from the brand', () => {
    for (const no of ['Reply: Salpido _ E Trade --New PO details ( 15 Dec 2026 )', 'Case 13550027762 · Amazon Vendor India: Re: [CASE 13550027762] payment', 'Fulva · Amazon.in: Daily run rate down 38%',
      'Brita · All platforms: No new data for 4 days', 'Raise BSY invoice', 'Add BSY india to Kwick matrics', 'Reply: GST REG NOTICE']) expect(fitForBrand(no), no).toBe(false);
    for (const yes of ['BSY Noni: Send stock to FBA', 'Brita: Clear slow stock', 'Replace POs for BLR4 appointment 1036039004985', 'P&L Finalization - Sahyapure',
      'Upload the January 2027 SKU-wise plan and forecast · Megha\'s']) expect(fitForBrand(yes), yes).toBe(true);
    expect(autoEntries([t('7', { title: 'Raise BSY invoice' }), t('8')], new Set()).map((e) => e.taskId)).toEqual(['8']);
  });
});
