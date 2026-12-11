import { describe, expect, it } from 'vitest';
import { dailyLog, istDay, windowStart } from './clientDaily';

describe('client daily log', () => {
  const work = [{ date: '2026-12-10', title: 'Fixed 12 listing images', team: 'CREATIVE', doneByName: 'Aaron' }, { date: '2026-11-01', title: 'Too old', team: 'ACCOUNT', doneByName: 'Veeresh' }];
  const cases = [{
    caseId: '123', platform: 'Amazon India', subject: 'Listing suppressed', status: 'RESOLVED', createdAt: '2026-12-09T05:00:00Z', resolvedAt: '2026-12-11T04:00:00Z',
    updates: [{ at: '2026-12-10T06:00:00Z', byId: 'a', byName: 'Shiva', text: 'Sent the invoice Amazon asked for', client: true }, { at: '2026-12-10T07:00:00Z', byId: 'a', byName: 'Shiva', text: 'internal: chase seller support', client: false }],
  }];
  const log = dailyLog(work, cases, '2026-12-01');
  it('newest day first, nothing before the window', () => expect(log.map((d) => d.day)).toEqual(['2026-12-11', '2026-12-10', '2026-12-09']));
  it('work first, then shared case updates; internal notes never', () => {
    const d10 = log.find((d) => d.day === '2026-12-10')!.items.map((i) => i.title);
    expect(d10).toEqual(['Fixed 12 listing images', 'Sent the invoice Amazon asked for']);
  });
  it('case raised and resolved are events of their own', () => {
    expect(log[0].items[0].title).toBe('Case resolved: Listing suppressed');
    expect(log[2].items[0].title).toMatch(/^Raised a case with Amazon India/);
  });
  it('India dates', () => {
    expect(istDay('2026-12-10T20:00:00Z')).toBe('2026-12-11');
    expect(windowStart(7, new Date('2026-12-11T06:00:00Z'))).toBe('2026-12-05');
  });
});
