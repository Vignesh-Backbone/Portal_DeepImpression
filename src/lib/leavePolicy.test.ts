import { describe, expect, it } from 'vitest';
import {
  leaveEligibility, resolveStage, fiscalYearLabel, fiscalYearMonths, fiscalYearOf, isPoolType, simulateYear,
  allowanceFor, availableAfter, simulateCalendarYear, usesNewPolicy, opensTooEarly, LEAVE_RULE_LINES, type LeaveDay,
} from './leavePolicy';

describe('from 1 January 2027: CL 5, SL 5, PL 8 a calendar year', () => {
  const full = { CASUAL: 5, SICK: 5, EARNED: 8 };
  it('starts in January 2027', () => {
    expect(usesNewPolicy({ year: 2026, month: 12 })).toBe(false);
    expect(usesNewPolicy({ year: 2027, month: 1 })).toBe(true);
  });
  it('gives everyone who joined before the year the full allowance', () => {
    expect(allowanceFor(2027, new Date('2025-06-10T12:00:00Z'))).toEqual(full);
    expect(allowanceFor(2027, null)).toEqual(full);
    expect(allowanceFor(2027, new Date('2027-01-05T12:00:00Z'))).toEqual(full); // January counts whole
  });
  it('gives someone who joins during the year the months left, rounded to half days', () => {
    expect(allowanceFor(2027, new Date('2027-07-01T12:00:00Z'))).toEqual({ CASUAL: 2.5, SICK: 2.5, EARNED: 4 });
    expect(allowanceFor(2027, new Date('2027-06-15T12:00:00Z'))).toEqual({ CASUAL: 3, SICK: 3, EARNED: 4.5 }); // 7 months
    expect(allowanceFor(2027, new Date('2027-12-20T12:00:00Z'))).toEqual({ CASUAL: 0.5, SICK: 0.5, EARNED: 0.5 });
    expect(allowanceFor(2027, new Date('2028-02-01T12:00:00Z'))).toEqual({ CASUAL: 0, SICK: 0, EARNED: 0 });
  });
  it('resets every year', () => {
    expect(allowanceFor(2028, new Date('2027-07-01T12:00:00Z'))).toEqual(full);
  });
  const day = (key: string, type: LeaveDay['type'], leaveId = 'L1'): LeaveDay => ({ key, type, leaveId });
  it('takes each kind of leave from its own balance', () => {
    const r = simulateCalendarYear({ year: 2027, allowance: full, days: [day('2027-02-01', 'SICK'), day('2027-02-02', 'SICK'), day('2027-03-10', 'CASUAL', 'L2')] });
    expect(r.pools.SICK).toEqual({ allowance: 5, used: 2, unpaid: 0, available: 3 });
    expect(r.pools.CASUAL.available).toBe(4);
    expect(r.pools.EARNED.available).toBe(8);
    expect(r.unpaidByLeave.size).toBe(0);
  });
  it('makes days beyond a balance unpaid, even when another balance has days left', () => {
    const days = ['01', '02', '03', '04', '05', '06', '08'].map((d) => day(`2027-04-${d}`, 'CASUAL'));
    const r = simulateCalendarYear({ year: 2027, allowance: full, days });
    expect(r.pools.CASUAL).toEqual({ allowance: 5, used: 5, unpaid: 2, available: 0 });
    expect(r.pools.EARNED.available).toBe(8);
    expect(r.unpaidByLeave.get('L1')).toEqual(['2027-04-06', '2027-04-08']);
    expect(r.months['2027-04']).toEqual({ taken: 7, used: 5, lop: 2 });
  });
  it('splits a day when only half a day is left', () => {
    const r = simulateCalendarYear({ year: 2027, allowance: { CASUAL: 0.5, SICK: 0.5, EARNED: 0.5 }, days: [day('2027-12-21', 'EARNED')] });
    expect(r.pools.EARNED).toEqual({ allowance: 0.5, used: 0.5, unpaid: 0.5, available: 0 });
  });
  it('counts only up to the month asked for, and gives the total left after each month', () => {
    const r = simulateCalendarYear({ year: 2027, allowance: full, upTo: { year: 2027, month: 2 }, days: [day('2027-02-01', 'SICK'), day('2027-05-03', 'EARNED')] });
    expect(r.pools.EARNED.used).toBe(0);
    expect(availableAfter(r, '2027-01')).toBe(18);
    expect(availableAfter(r, '2027-02')).toBe(17);
  });
  it('shows the new rule in Settings, with no carry forward or cash-out', () => {
    const text = LEAVE_RULE_LINES.map((l) => l.join(' ')).join(' ');
    expect(text).toMatch(/Casual Leave \(CL\) 5 days/);
    expect(text).toMatch(/Privilege Leave \(PL\) 8 days/);
    expect(text).not.toMatch(/1\.5 days/);
    expect(text).toMatch(/nothing is carried forward or cashed out/);
  });
});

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

describe('old rule (up to December 2026): 1.5 days a month', () => {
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

describe('leave types', () => {
  it('has three kinds of paid leave with a balance; loss of pay is unpaid', () => {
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

describe('the new balances open on 1 January 2027', () => {
  it('refuses CL, SL and PL for December 2026 but allows loss of pay', () => {
    expect(opensTooEarly('CASUAL', '2026-12-24')).toBe(true);
    expect(opensTooEarly('EARNED', '2026-12-31T00:00:00.000Z')).toBe(true);
    expect(opensTooEarly('SICK', '2027-01-01')).toBe(false);
    expect(opensTooEarly('LOP', '2026-12-24')).toBe(false);
  });
});
