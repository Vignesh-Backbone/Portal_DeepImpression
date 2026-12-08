import { describe, expect, it } from 'vitest';
import { JOBS, summarise, teamOf, workSchema, type WorkEntry } from './clientWork';

const e = (o: Partial<WorkEntry>): WorkEntry => ({ id: 'x', date: '2026-12-08', title: 'Did a thing', team: 'OPERATIONS', job: JOBS.OPERATIONS[0], count: 1, minutes: null, kind: 'KEPT_RUNNING', amount: null, currency: 'INR', how: null, proofUrl: null, doneByName: 'A', ...o });
const ok = { date: '2026-12-01', title: 'Fixed nine hidden listings', team: 'OPERATIONS', job: JOBS.OPERATIONS[0], count: 9, kind: 'KEPT_RUNNING' };

describe('workSchema', () => {
  it('takes a plain entry with no amount', () => { expect(workSchema.safeParse(ok).success).toBe(true); });
  it('wants to know how an amount was worked out', () => {
    expect(workSchema.safeParse({ ...ok, kind: 'MONEY_SAVED', amount: 5000 }).success).toBe(false);
    expect(workSchema.safeParse({ ...ok, kind: 'MONEY_SAVED', amount: 5000, how: 'Amount credited by Amazon' }).success).toBe(true);
  });
  it('refuses a job from another team, a future day and a non-https proof link', () => {
    expect(workSchema.safeParse({ ...ok, job: JOBS.CREATIVE[0] }).success).toBe(false);
    expect(workSchema.safeParse({ ...ok, date: '2099-01-01' }).success).toBe(false);
    expect(workSchema.safeParse({ ...ok, proofUrl: 'http://example.com/a' }).success).toBe(false);
    expect(workSchema.safeParse({ ...ok, proofUrl: 'javascript:alert(1)' }).success).toBe(false);
  });
});

describe('teamOf', () => {
  it('reads the team from the department', () => {
    expect(teamOf('Operations')).toBe('OPERATIONS'); expect(teamOf('Creative')).toBe('CREATIVE'); expect(teamOf('Warehouse')).toBe('WAREHOUSE'); expect(teamOf(null)).toBe('ACCOUNT');
  });
});

describe('summarise', () => {
  const s = summarise([
    e({ date: '2026-11-24', kind: 'MONEY_SAVED', amount: 1000, minutes: 90, doneByName: 'B' }),
    e({ date: '2026-12-02', kind: 'EXTRA_SALES', amount: 5000, count: 9 }),
    e({ date: '2026-12-05', kind: 'MONEY_SAVED', amount: 200, team: 'ACCOUNT', job: JOBS.ACCOUNT[0] }),
    e({ date: '2026-12-06', kind: 'MONEY_SAVED', amount: 70, currency: 'AED' }),
  ]);
  it('adds up by result in the main currency only', () => { expect(s.currency).toBe('INR'); expect(s.saved).toBe(1200); expect(s.sales).toBe(5000); expect(s.otherCurrency).toBe(1); });
  it('counts jobs, time and people', () => { expect(s.jobs).toBe(12); expect(s.minutes).toBe(90); expect(s.people).toBe(2); expect(s.since).toBe('2026-11-24'); });
  it('groups the history by month, newest first', () => { expect(s.months.map((m) => m.month)).toEqual(['2026-12', '2026-11']); expect(s.months[0].saved).toBe(200); expect(s.months[0].entries[0].date).toBe('2026-12-06'); });
  it('counts each job by team', () => { expect(s.teams.find((t) => t.team === 'OPERATIONS')?.jobs[0]).toEqual({ job: JOBS.OPERATIONS[0], count: 11 }); });
  it('copes with nothing', () => { expect(summarise([]).months).toEqual([]); });
});
