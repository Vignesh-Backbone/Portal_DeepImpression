import { describe, expect, it } from 'vitest';
import { planDueDate, planTaskTitle } from './monthlyPlanTasks';

describe('monthly plan tasks', () => {
  it('names next month and the brand', () => expect(planTaskTitle('2027-01', 'Double Horse')).toBe('Upload the January 2027 SKU-wise plan and forecast · Double Horse'));
  it('is due on the last day of the month at 6 pm India time', () => {
    expect(planDueDate(new Date('2026-12-25T04:30:00Z')).toISOString()).toBe('2026-12-31T12:30:00.000Z');
    expect(planDueDate(new Date('2027-02-25T04:30:00Z')).toISOString()).toBe('2027-02-28T12:30:00.000Z');
  });
});
