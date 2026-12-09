import { describe, it, expect } from 'vitest';
import { planMomSync, sheetClosed, deskDone } from './momSync';

const task = (momId: string, status: string) => ({ id: 't-' + momId, humanId: 'TASK-' + momId, momId, status, doneAt: '2026-12-09T20:00:00.000Z' });

describe('MOM tracker sync', () => {
  it('reads closed rows and finished tasks', () => {
    expect(sheetClosed('Closed')).toBe(true);
    expect(sheetClosed(' done – sent ')).toBe(true);
    expect(sheetClosed('Open – partly done')).toBe(false);
    expect(sheetClosed('Ongoing')).toBe(false);
    expect(deskDone('DONE')).toBe(true);
    expect(deskDone('IN_PROGRESS')).toBe(false);
  });
  it('closes the tracker row when the Desk task is finished, with the India date', () => {
    const p = planMomSync([{ id: 'A1', status: 'Open' }], [task('A1', 'DONE')]);
    expect(p.toSheet).toEqual([{ id: 'A1', status: 'Closed', evidence: 'Done in Backbone Desk (TASK-A1) on 2026-12-10' }]);
    expect(p.toDesk).toEqual([]);
  });
  it('finishes the Desk task when the tracker row is closed', () => {
    const p = planMomSync([{ id: 'A2', status: 'Closed' }], [task('A2', 'TO_DO')]);
    expect(p.toDesk).toEqual([{ taskId: 't-A2', humanId: 'TASK-A2', momId: 'A2' }]);
    expect(p.toSheet).toEqual([]);
  });
  it('leaves matching pairs and missing rows alone', () => {
    const p = planMomSync([{ id: 'A3', status: 'Open' }, { id: 'A4', status: 'Closed' }], [task('A3', 'IN_PROGRESS'), task('A4', 'CLOSED'), task('GONE', 'DONE')]);
    expect(p).toEqual({ toSheet: [], toDesk: [] });
  });
});
