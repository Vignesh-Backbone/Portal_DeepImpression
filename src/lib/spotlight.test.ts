import { describe, expect, it } from 'vitest';
import { awayLabel, buildManaged, cleanLink, daysAway, isLive, orderSpotlight, packManaged, planItem, unpackManaged, guestItems, GUEST_HOLIDAY_NOTE, type SpotItem } from './spotlight';

const ist = (s: string) => new Date(`${s}+05:30`);
const item = (id: string, at: string, allDay = false): SpotItem => ({ id, kind: 'event', title: id, at: ist(at).toISOString(), allDay });

describe('what an Admin adds', () => {
  it('reads a date with no time as a whole day in India', () => {
    const e = buildManaged({ title: '  Annual   day ', date: '2027-01-15' })!;
    expect(e.title).toBe('Annual day');
    expect(e.allDay).toBe(true);
    expect(e.at).toBe(ist('2027-01-15T00:00:00').toISOString());
    expect(e.kind).toBe('event');
  });
  it('keeps a time of day as India time', () => {
    const e = buildManaged({ title: 'Appraisal forms close', date: '2027-01-10', time: '18:00', kind: 'deadline' })!;
    expect(e.allDay).toBe(false);
    expect(e.at).toBe('2027-01-10T12:30:00.000Z');
    expect(e.kind).toBe('deadline');
  });
  it('refuses a blank title or a bad date', () => {
    expect(buildManaged({ title: ' ', date: '2027-01-10' })).toBeNull();
    expect(buildManaged({ title: 'x', date: '10/01/2027' })).toBeNull();
    expect(buildManaged({ title: 'x', date: '2027-13-45' })).toBeNull();
  });
  it('survives storage', () => {
    const e = buildManaged({ title: 'Town hall', date: '2027-01-20', time: '16:00', note: 'Fourth floor', link: '/communication' })!;
    expect(unpackManaged('a1', packManaged(e))).toEqual({ id: 'a1', ...e });
    expect(unpackManaged('a2', 'nonsense')).toBeNull();
    expect(unpackManaged('a3', '{"t":"x","a":"not a date"}')).toBeNull();
  });
  it('only links inside Desk or to https', () => {
    expect(cleanLink('/tasks?mine=1')).toBe('/tasks?mine=1');
    expect(cleanLink('https://example.com/a')).toBe('https://example.com/a');
    expect(cleanLink('javascript:alert(1)')).toBeUndefined();
    expect(cleanLink('//evil.example')).toBeUndefined();
    expect(cleanLink('http://example.com')).toBeUndefined();
    expect(cleanLink('')).toBeUndefined();
  });
});

describe('what shows', () => {
  const now = ist('2027-01-10T15:00:00');
  it('keeps a whole-day item through its day and a timed one until its moment', () => {
    expect(isLive(item('a', '2027-01-10T00:00:00', true), now)).toBe(true);
    expect(isLive(item('b', '2027-01-09T00:00:00', true), now)).toBe(false);
    expect(isLive(item('c', '2027-01-10T14:59:00'), now)).toBe(false);
    expect(isLive(item('d', '2027-01-10T15:01:00'), now)).toBe(true);
  });
  it('puts the nearest first and drops the past', () => {
    const out = orderSpotlight([item('far', '2027-03-01T10:00:00'), item('gone', '2027-01-01T10:00:00'), item('near', '2027-01-11T10:00:00')], now);
    expect(out.map((i) => i.id)).toEqual(['near', 'far']);
  });
  it('counts days by the India calendar', () => {
    expect(daysAway(ist('2027-01-10T23:59:00').toISOString(), now)).toBe(0);
    expect(daysAway(ist('2027-01-11T00:01:00').toISOString(), now)).toBe(1);
    expect(awayLabel(ist('2027-01-10T18:00:00').toISOString(), now)).toBe('Today');
    expect(awayLabel(ist('2027-01-11T09:00:00').toISOString(), now)).toBe('Tomorrow');
    expect(awayLabel(ist('2027-01-15T09:00:00').toISOString(), now)).toBe('In 5 days');
  });
});

describe('plan submission', () => {
  const due = ist('2026-12-31T18:00:00');
  it('is not shown when nothing is open', () => {
    expect(planItem(0, due, 'January 2027', true)).toBeNull();
  });
  it('speaks to the person or about the team', () => {
    expect(planItem(1, due, 'January 2027', true)?.note).toBe('One of your brands still needs its SKU-wise plan and forecast.');
    expect(planItem(3, due, 'January 2027', false)?.note).toBe('3 brands are still waiting for a SKU-wise plan and forecast.');
    expect(planItem(3, due, 'January 2027', false)?.title).toBe('January 2027 plans are due');
  });
});

describe('what clients see', () => {
  const now = new Date('2026-12-25T06:00:00Z');
  it('keeps the tick for clients through saving', () => {
    const built = buildManaged({ title: 'Client meet', date: '2027-01-10', clients: true })!;
    expect(unpackManaged('a', packManaged(built))?.clients).toBe(true);
    expect(unpackManaged('b', packManaged(buildManaged({ title: 'Town hall', date: '2027-01-10' })!))?.clients).toBeUndefined();
  });
  it('shows only client-marked items and holidays, with no staff links or notes', () => {
    const items: SpotItem[] = [
      { id: '1', ...buildManaged({ title: 'Town hall', date: '2027-01-05' })! },
      { id: '2', ...buildManaged({ title: 'Client meet', date: '2027-01-10', clients: true, link: '/holidays', note: 'Bengaluru' })! },
      { id: '3', ...buildManaged({ title: 'Webinar', date: '2027-01-12', clients: true, link: 'https://example.com/w' })! },
      { id: 'holiday:1', kind: 'holiday', title: 'New Year', at: '2026-12-31T18:30:00.000Z', allDay: true, note: 'internal note', link: '/holidays' },
      planItem(4, new Date('2026-12-31T12:30:00Z'), 'January 2027', false)!,
    ];
    const seen = guestItems(orderSpotlight(items, now));
    expect(seen.map((i) => i.title)).toEqual(['New Year', 'Client meet', 'Webinar']);
    expect(seen[0]).toMatchObject({ note: GUEST_HOLIDAY_NOTE });
    expect(seen[0].link).toBeUndefined();
    expect(seen[1].link).toBeUndefined();
    expect(seen[1].note).toBe('Bengaluru');
    expect(seen[2].link).toBe('https://example.com/w');
    expect(seen.some((i) => i.managed || i.clients)).toBe(false);
  });
});
