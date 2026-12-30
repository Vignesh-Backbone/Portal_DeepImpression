import { describe, expect, it } from 'vitest';
import { addMonths, daysUntil, forecast, monthlyEquivalent, needsReminder, nextRenewalAfter, renewalsBetween, totals, type SubLike } from './subscriptions';
import { followUpStatus, leadNeedsReminder, summarize } from './funnel';
import { canSeeLead, canSeeOwn, cleanModules, hasModule, leadScope, ownScope, FINANCE_OWNER, FINANCE_UPLOAD, canUploadFinance, otherModules } from './scope';

const sub = (over: Partial<SubLike> = {}): SubLike => ({ id: 's1', name: 'Canva', amount: 1200, cycle: 'MONTHLY', nextRenewal: '2026-11-05', status: 'ACTIVE', remindDaysBefore: 7, remindedFor: null, ...over });

describe('subscription dates', () => {
  it('adds months and keeps the day, using the last day of a short month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31'); // the anchor day brings it back
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-12-10', 12)).toBe('2027-12-10');
    expect(nextRenewalAfter('2026-10-31', 'MONTHLY')).toBe('2026-11-30');
    expect(nextRenewalAfter('2026-10-31', 'HALF_YEARLY')).toBe('2027-04-30');
  });
});

describe('subscription money', () => {
  it('turns every billing cycle into a monthly cost', () => {
    expect(monthlyEquivalent(1200, 'MONTHLY')).toBe(1200);
    expect(monthlyEquivalent(3000, 'QUARTERLY')).toBe(1000);
    expect(monthlyEquivalent(12000, 'YEARLY')).toBe(1000);
    expect(monthlyEquivalent(100, 'YEARLY')).toBe(8.33);
  });
  it('adds up only the active ones', () => {
    const t = totals([sub(), sub({ id: 's2', amount: 12000, cycle: 'YEARLY' }), sub({ id: 's3', status: 'PAUSED' }), sub({ id: 's4', status: 'CANCELLED' })]);
    expect(t).toEqual({ activeCount: 2, monthly: 2200, yearly: 26400 });
  });
});

describe('renewal calendar', () => {
  it('lists every payment that falls in a period', () => {
    const r = renewalsBetween([sub(), sub({ id: 's2', name: 'Domain', amount: 900, cycle: 'YEARLY', nextRenewal: '2027-01-20' })], '2026-11-01', '2027-02-28');
    expect(r.map((x) => `${x.date} ${x.name}`)).toEqual(['2026-11-05 Canva', '2026-12-05 Canva', '2027-01-05 Canva', '2027-01-20 Domain', '2027-02-05 Canva']);
  });
  it('ignores paused and cancelled ones', () => {
    expect(renewalsBetween([sub({ status: 'PAUSED' }), sub({ id: 'x', status: 'CANCELLED' })], '2026-11-01', '2027-12-31')).toEqual([]);
  });
  it('builds a 12-month forecast starting this month', () => {
    const f = forecast([sub(), sub({ id: 's2', name: 'Domain', amount: 9600, cycle: 'YEARLY', nextRenewal: '2027-01-20' })], '2026-10-31', 12);
    expect(f).toHaveLength(12);
    expect(f[0].month).toBe('2026-10');
    expect(f[0].total).toBe(0);              // Canva's next payment is 5 Nov
    expect(f[1]).toMatchObject({ month: '2026-11', total: 1200 });
    expect(f[3]).toMatchObject({ month: '2027-01', total: 1200 + 9600 });
    expect(f[11].month).toBe('2027-09');
  });
});

describe('subscription reminders', () => {
  it('reminds once, from the chosen number of days before', () => {
    expect(needsReminder(sub(), '2026-10-28')).toBe(false);                          // 8 days ahead
    expect(needsReminder(sub(), '2026-10-29')).toBe(true);                           // 7 days ahead
    expect(needsReminder(sub({ remindedFor: '2026-11-05' }), '2026-11-01')).toBe(false); // already told
    expect(needsReminder(sub({ remindedFor: '2026-10-05' }), '2026-11-01')).toBe(true);  // told about last cycle
    expect(needsReminder(sub(), '2026-11-08')).toBe(true);                           // overdue, not yet reminded
    expect(needsReminder(sub({ status: 'PAUSED' }), '2026-11-01')).toBe(false);
    expect(daysUntil('2026-10-31', '2026-11-05')).toBe(5);
  });
});

describe('sales funnel', () => {
  const leads = [
    { stage: 'NEW', valueInr: 10000 }, { stage: 'MEETING', valueInr: 40000 }, { stage: 'PROPOSAL', valueInr: 100000 },
    { stage: 'WON', valueInr: 60000 }, { stage: 'WON', valueInr: 20000 }, { stage: 'LOST', valueInr: 30000 }, { stage: 'NEGOTIATION', valueInr: null },
  ];
  it('counts and values each stage and the open pipeline', () => {
    const s = summarize(leads);
    expect(s.openCount).toBe(4);
    expect(s.openValue).toBe(150000);
    expect(s.byStage.find((b) => b.stage === 'WON')).toMatchObject({ count: 2, value: 80000 });
  });
  it('forecasts by the usual chance of each stage', () => {
    expect(summarize(leads).weightedValue).toBe(Math.round(10000 * 0.05 + 40000 * 0.25 + 100000 * 0.5));
  });
  it('works out a win rate from closed deals only', () => {
    expect(summarize(leads).winRate).toBe(67);
    expect(summarize([{ stage: 'NEW' }]).winRate).toBeNull();
  });
  it('flags late and due follow-ups, not for closed deals', () => {
    expect(followUpStatus('NEW', '2026-10-30', '2026-10-31')).toBe('overdue');
    expect(followUpStatus('NEW', '2026-10-31', '2026-10-31')).toBe('today');
    expect(followUpStatus('NEW', '2026-11-02', '2026-10-31')).toBe('soon');
    expect(followUpStatus('NEW', '2026-11-10', '2026-10-31')).toBeNull();
    expect(followUpStatus('WON', '2026-10-30', '2026-10-31')).toBeNull();
    expect(followUpStatus('NEW', null, '2026-10-31')).toBeNull();
  });
  it('reminds once per follow-up date', () => {
    expect(leadNeedsReminder({ stage: 'NEW', nextFollowUp: '2026-10-31' }, '2026-10-31')).toBe(true);
    expect(leadNeedsReminder({ stage: 'NEW', nextFollowUp: '2026-10-31', followUpRemindedFor: '2026-10-31' }, '2026-10-31')).toBe(false);
    expect(leadNeedsReminder({ stage: 'NEW', nextFollowUp: '2026-11-03' }, '2026-10-31')).toBe(false);
    expect(leadNeedsReminder({ stage: 'LOST', nextFollowUp: '2026-10-31' }, '2026-10-31')).toBe(false);
  });
});

describe('who sees which records', () => {
  const admin = { id: 'a1', isAdmin: true };
  const staff = { id: 's1', isAdmin: false };
  it('lets an admin see everything', () => {
    expect(leadScope(admin)).toEqual({});
    expect(ownScope(admin)).toEqual({});
    expect(canSeeLead(admin, { createdById: 'someone', ownerId: 'else' })).toBe(true);
    expect(canSeeOwn(admin, { createdById: 'someone' })).toBe(true);
  });
  it('lets anyone else see only their own', () => {
    expect(ownScope(staff)).toEqual({ createdById: 's1' });
    expect(leadScope(staff)).toEqual({ OR: [{ createdById: 's1' }, { ownerId: 's1' }] });
    expect(canSeeOwn(staff, { createdById: 's1' })).toBe(true);
    expect(canSeeOwn(staff, { createdById: 'a1' })).toBe(false);
    expect(canSeeLead(staff, { createdById: 'a1', ownerId: 's1' })).toBe(true);   // handed to them
    expect(canSeeLead(staff, { createdById: 'a1', ownerId: 'a1' })).toBe(false);
    expect(canSeeLead(staff, { createdById: 'a1' })).toBe(false);
  });
  it('gives admins the sales funnel, and others only what they were given', () => {
    expect(hasModule({ role: 'ADMIN' }, 'sales')).toBe(true);
    expect(hasModule({ role: 'EMPLOYEE', moduleAccess: [] }, 'sales')).toBe(false);
    expect(hasModule({ role: 'EMPLOYEE', moduleAccess: ['sales'] }, 'sales')).toBe(true);
    expect(hasModule({ role: 'EMPLOYEE' }, 'sales')).toBe(false);
  });
  it('opens Finance only to the owner and the people he named, admin or not', () => {
    expect(hasModule({ role: 'ADMIN', email: 'someone@example.test' }, 'finance')).toBe(false);
    expect(hasModule({ role: 'ADMIN', email: ` ${FINANCE_OWNER.toUpperCase()} ` }, 'finance')).toBe(true);
    for (const o of ['anjunair@backboneindia.com', 'prejith@backboneindia.com']) expect(hasModule({ role: 'ADMIN', email: o }, 'finance')).toBe(true);
    expect(hasModule({ role: 'EMPLOYEE', moduleAccess: ['finance'], email: 'accountant@example.test' }, 'finance')).toBe(true);
    expect(hasModule({ role: 'ADMIN', moduleAccess: ['finance'] }, 'finance')).toBe(true);
    expect(hasModule({ role: 'EMPLOYEE', moduleAccess: ['sales'] }, 'finance')).toBe(false);
  });
  it('ignores unknown section names and repeats', () => {
    expect(cleanModules(['finance', 'sales', 'sales', 'payroll', 7])).toEqual(['sales', 'finance']);
    expect(cleanModules(null)).toEqual([]);
  });
});

describe('finance upload-only access', () => {
  it('lets the person upload without opening Finance', () => {
    const u = { role: 'EMPLOYEE', moduleAccess: [FINANCE_UPLOAD], email: 'someone@example.com' };
    expect(canUploadFinance(u)).toBe(true);
    expect(hasModule(u, 'finance')).toBe(false);
    expect(cleanModules(u.moduleAccess)).toEqual([]); // not a page they can open
    expect(otherModules(u.moduleAccess)).toEqual([FINANCE_UPLOAD]); // and a change to their other access keeps it
    expect(canUploadFinance({ role: 'ADMIN', moduleAccess: [], email: 'admin@example.com' })).toBe(false);
    expect(canUploadFinance({ role: 'EMPLOYEE', moduleAccess: ['finance'], email: 'x@example.com' })).toBe(true);
  });
});
