import { describe, expect, it } from 'vitest';
import { escalationStep, ESCALATION_CEO_ID, ESCALATION_LEAD_ID, type EscalationTask } from './taskEscalation';

const now = new Date('2026-12-10T04:30:00Z'); // 10:00 IST
const base: EscalationTask = { status: 'IN_PROGRESS', dueDate: new Date('2026-12-08T10:00:00Z'), assigneeId: 'keerthi', escalatedToLeadAt: null, escalatedToCeoAt: null, escalationAckAt: null };
const hrs = (h: number) => new Date(now.getTime() - h * 3600e3);

describe('overdue escalation', () => {
  it('goes to Arun first', () => expect(escalationStep(base, now, false)).toBe('lead'));
  it('due today is not overdue yet', () => expect(escalationStep({ ...base, dueDate: new Date('2026-12-10T12:00:00Z') }, now, false)).toBeNull());
  it('goes to Vineeth when Arun has not responded in 12 hours', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(12) }, now, false)).toBe('ceo'));
  it('a run started a few minutes early still counts as 12 hours', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(11.9) }, now, false)).toBe('ceo'));
  it('waits while under 12 hours', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(6) }, now, false)).toBeNull());
  it('stays with Arun once he pressed I am on it', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(12), escalationAckAt: hrs(3) }, now, false)).toBeNull());
  it('stays with Arun once he commented or changed it', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(12) }, now, true)).toBeNull());
  it('Arun\'s own overdue task goes straight to Vineeth', () => expect(escalationStep({ ...base, assigneeId: ESCALATION_LEAD_ID }, now, false)).toBe('ceo'));
  it('Vineeth\'s own tasks and unassigned tasks are left alone', () => {
    expect(escalationStep({ ...base, assigneeId: ESCALATION_CEO_ID }, now, false)).toBeNull();
    expect(escalationStep({ ...base, assigneeId: null }, now, false)).toBeNull();
  });
  it('is not sent to Vineeth twice', () => expect(escalationStep({ ...base, escalatedToLeadAt: hrs(24), escalatedToCeoAt: hrs(12) }, now, false)).toBeNull());
  it('clears once done or given a new date', () => {
    expect(escalationStep({ ...base, status: 'DONE', escalatedToLeadAt: hrs(12) }, now, false)).toBe('clear');
    expect(escalationStep({ ...base, dueDate: new Date('2026-12-12T00:00:00Z'), escalatedToLeadAt: hrs(12) }, now, false)).toBe('clear');
  });
});
