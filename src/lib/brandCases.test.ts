import { caseDue, caseTaskMove } from './brandCases';
import { describe, expect, it } from 'vitest';
import { ageDays, caseSummary, clientUpdates, isOpsLike } from './brandCases';

const now = new Date('2026-12-10T12:00:00Z');
describe('brand cases', () => {
  it('counts days open until resolved', () => {
    expect(ageDays('2026-12-01T12:00:00Z', null, now)).toBe(9);
    expect(ageDays('2026-12-01T12:00:00Z', '2026-12-04T12:00:00Z', now)).toBe(3);
  });
  it('summarises open, waiting on brand, over a week and resolved in 30 days', () => {
    const s = caseSummary([
      { status: 'OPEN', createdAt: '2026-12-01T00:00:00Z', resolvedAt: null },
      { status: 'WAITING_BRAND', createdAt: '2026-12-09T00:00:00Z', resolvedAt: null },
      { status: 'RESOLVED', createdAt: '2026-11-01T00:00:00Z', resolvedAt: '2026-12-05T00:00:00Z' },
      { status: 'CLOSED', createdAt: '2026-09-01T00:00:00Z', resolvedAt: '2026-09-05T00:00:00Z' },
    ], now);
    expect(s).toEqual({ open: 2, waitingBrand: 1, over7: 1, resolved30: 1 });
  });
  it('treats Operations, admins and see-all people as Ops', () => {
    expect(isOpsLike({ role: 'EMPLOYEE', department: 'Operations' })).toBe(true);
    expect(isOpsLike({ role: 'EMPLOYEE', department: 'Sales' })).toBe(false);
    expect(isOpsLike({ role: 'EMPLOYEE', department: 'Sales' }, true)).toBe(true);
  });
  it('shows a brand only the updates meant for it', () => {
    expect(clientUpdates([{ at: '', byId: '', byName: '', text: 'internal' }, { at: '', byId: '', byName: '', text: 'for you', client: true }]).map((u) => u.text)).toEqual(['for you']);
  });
});

describe('caseTaskMove', () => {
  it('finishes the task when the case is closed, and brings it back when the case is opened again', () => {
    expect(caseTaskMove(false, true, 'TO_DO')).toBe('DONE');
    expect(caseTaskMove(true, false, 'DONE')).toBe('IN_PROGRESS');
  });
  it('leaves the task alone otherwise', () => {
    expect(caseTaskMove(false, true, 'DONE')).toBeNull();
    expect(caseTaskMove(false, false, 'TO_DO')).toBeNull();
    expect(caseTaskMove(false, false, 'DONE')).toBeNull();
  });
});

describe('caseDue', () => {
  it('is noon India time three days after the update, by the India day', () => {
    expect(caseDue(new Date('2026-12-16T04:00:00Z')).toISOString()).toBe('2026-12-19T06:30:00.000Z');
    expect(caseDue(new Date('2026-12-16T20:00:00Z')).toISOString()).toBe('2026-12-20T06:30:00.000Z'); // already 17 Dec in India
  });
});
