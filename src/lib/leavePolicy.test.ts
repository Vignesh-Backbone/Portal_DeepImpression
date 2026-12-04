import { describe, expect, it } from 'vitest';
import {
  leaveEligibility, resolveStage, canSettle, cashOutAmount, cashOutPerDay, fiscalYearLabel, fiscalYearMonths, fiscalYearOf, isPoolType, settleBalance, simulateYear,
} from './leavePolicy';

describe('accounting year (April to March)', () => {
  it('names the year by the April it starts in', () => {
    expect(fiscalYearOf({ year: 2026, month: 3 })).toBe(2025);
    expect(fiscalYearOf({ year: 2026, month: 4 })).toBe(2026);
    expect(fiscalYearOf({ year: 2026, month: 10 })).toBe(2026);
    expect(fiscalYearOf({ year: 2027, month: 3 })).toBe(2026);
    expect(fiscalYearLabel(2026)).toBe('2026-27');
    expect(fiscalYearLabel(2099)).toBe('2099-00');
  });
  it('runs April to March', () => {
    const m = fiscalYearMonths(2026);
    expect(m).toHaveLength(12);
    expect(m[0]).toEqual({ year: 2026, month: 4 });
    expect(m[11]).toEqual({ year: 2027, month: 3 });
  });
});

describe('1.5 days a month', () => {
  it('credits 1.5 for every month of the year so far', () => {
    const r = simulateYear({ fiscalYear: 2026, upTo: { year: 2026, month: 10 } }); // Apr..Oct = 7 months
    expect(r.accrued).toBe(10.5);
    expect(r.balance).toBe(10.5);
  });
  it('starts from the month the person joined', () => {
    const r = simulateYear({ fiscalYear: 2026, earnsFrom: { year: 2026, month: 9 }, upTo: { year: 2026, month: 10 } });
    expect(r.accrued).toBe(3);
    expect(r.balance).toBe(3);
  });
  it('takes leave out of the balance and counts the rest as unpaid', () => {
    const r = simulateYear({ fiscalYear: 2026, earnsFrom: { year: 2026, month: 9 }, taken: { '2026-09': 2, '2026-10': 3 }, upTo: { year: 2026, month: 10 } });
    // Sep: 1.5 earned, 2 taken -> 1.5 covered, 0.5 unpaid. Oct: 1.5 earned, 3 taken -> 1.5 covered, 1.5 unpaid.
    expect(r.used).toBe(3);
    expect(r.lop).toBe(2);
    expect(r.balance).toBe(0);
    expect(r.months.find((m) => m.month === 9)).toMatchObject({ credit: 1.5, taken: 2, used: 1.5, lop: 0.5, balanceEnd: 0 });
  });
  it('lets an unused balance build up and cover a later, longer leave', () => {
    const r = simulateYear({ fiscalYear: 2026, taken: { '2026-07': 4 }, upTo: { year: 2026, month: 7 } }); // Apr,May,Jun,Jul = 6 earned
    expect(r.lop).toBe(0);
    expect(r.balance).toBe(2);
  });
  it('adds the balance brought forward from last year', () => {
    const r = simulateYear({ fiscalYear: 2027, carriedForward: 6, upTo: { year: 2027, month: 4 } });
    expect(r.balance).toBe(7.5);
    expect(r.carriedForward).toBe(6);
  });
  it('supports half days', () => {
    const r = simulateYear({ fiscalYear: 2026, taken: { '2026-04': 0.5 }, upTo: { year: 2026, month: 4 } });
    expect(r.balance).toBe(1);
  });
  it('gives 18 days over a full year', () => {
    expect(simulateYear({ fiscalYear: 2026, upTo: { year: 2027, month: 3 } }).balance).toBe(18);
  });
});

describe('year end: carry forward or cash out', () => {
  it('carries forward whatever is not cashed out', () => {
    expect(settleBalance(10, 0)).toEqual({ cashOut: 0, carryForward: 10 });
    expect(settleBalance(10, 10)).toEqual({ cashOut: 10, carryForward: 0 });
    expect(settleBalance(10, 4)).toEqual({ cashOut: 4, carryForward: 6 });
  });
  it('never cashes out more than the balance, or a negative amount', () => {
    expect(settleBalance(5, 9)).toEqual({ cashOut: 5, carryForward: 0 });
    expect(settleBalance(5, -3)).toEqual({ cashOut: 0, carryForward: 5 });
  });
  it('pays a day as basic divided by 26', () => {
    expect(cashOutPerDay(26000)).toBe(1000);
    expect(cashOutAmount(4.5, 26000)).toBe(4500);
  });
  it('opens the settlement in March', () => {
    expect(canSettle(2026, { year: 2027, month: 2 })).toBe(false);
    expect(canSettle(2026, { year: 2027, month: 3 })).toBe(true);
    expect(canSettle(2026, { year: 2027, month: 5 })).toBe(true);
  });
});

describe('leave types', () => {
  it('counts old sick and casual records as paid leave, and loss of pay as unpaid', () => {
    expect(isPoolType('EARNED')).toBe(true);
    expect(isPoolType('SICK')).toBe(true);
    expect(isPoolType('CASUAL')).toBe(true);
    expect(isPoolType('LOP')).toBe(false);
  });
});

describe('who earns leave: interns, probation, confirmed', () => {
  const created = new Date('2026-09-25T06:00:00Z');
  const joined  = new Date('2026-09-28T12:00:00Z');
  const now     = new Date('2026-10-21T06:00:00Z');

  it('works out the stage from the designation until an admin sets it', () => {
    expect(resolveStage(null, 'Marketing intern')).toEqual({ stage: 'INTERN', assumed: true });
    expect(resolveStage(undefined, 'Co-Founder')).toEqual({ stage: 'CONFIRMED', assumed: true });
    expect(resolveStage('PROBATION', 'Marketing intern')).toEqual({ stage: 'PROBATION', assumed: false });
  });
  it('gives interns no paid leave at all', () => {
    const e = leaveEligibility({ stage: 'INTERN', joiningDate: joined, createdAt: created }, now);
    expect(e.earnsFrom).toBeNull();
    expect(simulateYear({ fiscalYear: 2026, earnsFrom: e.earnsFrom ?? 'never', taken: { '2026-10': 9 }, upTo: { year: 2026, month: 10 } }))
      .toMatchObject({ accrued: 0, balance: 0, used: 0, lop: 9 });
  });
  it('starts a new full-time joiner on a 3-month probation with no leave until it ends', () => {
    const e = leaveEligibility({ stage: 'PROBATION', joiningDate: joined, createdAt: created }, now);
    expect(e.probationEndsOn?.toISOString().slice(0, 10)).toBe('2026-12-28');
    expect(e.earnsFrom).toEqual({ year: 2026, month: 12 });
    const r = simulateYear({ fiscalYear: 2026, earnsFrom: e.earnsFrom, upTo: { year: 2027, month: 1 } });
    expect(r.accrued).toBe(3); // December and January
  });
  it('lets an admin end probation early or set its end date', () => {
    const early = leaveEligibility({ stage: 'PROBATION', joiningDate: joined, createdAt: created, probationEndsOn: new Date('2026-11-10T12:00:00Z') }, now);
    expect(early.earnsFrom).toEqual({ year: 2026, month: 11 });
    const done = leaveEligibility({ stage: 'CONFIRMED', joiningDate: joined, createdAt: created, probationEndsOn: new Date('2026-10-21T12:00:00Z') }, now);
    expect(done.earnsFrom).toEqual({ year: 2026, month: 10 }); // from the month probation was completed, not back-dated to joining
  });
  it('gives confirmed staff leave from the month they joined', () => {
    const e = leaveEligibility({ stage: 'CONFIRMED', joiningDate: new Date('2026-04-02T12:00:00Z'), createdAt: created }, now);
    expect(e.earnsFrom).toEqual({ year: 2026, month: 4 });
    expect(e.summary).toContain('1.5 days');
  });
  it('explains itself in plain words', () => {
    expect(leaveEligibility({ stage: 'INTERN', createdAt: created }, now).summary).toMatch(/Interns do not earn paid leave/);
    expect(leaveEligibility({ stage: 'PROBATION', joiningDate: joined, createdAt: created }, now).summary).toMatch(/On probation until 28 December 2026/);
  });
});
