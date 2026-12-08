import { describe, expect, it } from 'vitest';
import type { Meeting } from '@/lib/google/calendar';
import { forTeam, parseDay, phaseOf, sortMembers, summarize, type TeamMemberMeetings } from './teamMeetings';

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'e1', title: 'Fregor weekly review', start: '2026-12-09T05:00:00.000Z', end: '2026-12-09T05:30:00.000Z',
  meetLink: 'https://meet.google.com/abc', location: 'Room 2', organizer: 'Veeresh', attendees: 4, private: false, ...over,
});
const member = (name: string, over: Partial<TeamMemberMeetings> = {}): TeamMemberMeetings => ({
  userId: name, name, designation: null, avatarUrl: null, connected: true, meetings: [], ...over,
});
const at = (iso: string) => Date.parse(iso);

describe('forTeam', () => {
  it('keeps the title and link of a normal meeting, but not the place or organiser', () => {
    const m = forTeam(meeting());
    expect(m).toEqual({ id: 'e1', title: 'Fregor weekly review', start: '2026-12-09T05:00:00.000Z', end: '2026-12-09T05:30:00.000Z', meetLink: 'https://meet.google.com/abc', attendees: 4, private: false });
  });
  it('shows a private event only as Busy, with no link and no head count', () => {
    const m = forTeam(meeting({ private: true, title: 'Doctor' }));
    expect(m.title).toBe('Busy');
    expect(m.meetLink).toBeNull();
    expect(m.attendees).toBe(0);
    expect(JSON.stringify(m)).not.toContain('Doctor');
  });
});

describe('parseDay', () => {
  it('accepts a real date', () => expect(parseDay('2026-12-10', '2026-12-09')).toBe('2026-12-10'));
  it('falls back to today for junk, a missing value or an impossible date', () => {
    for (const v of [null, undefined, '', 'tomorrow', '2026-13-01', '2026-02-30', '2026-12-1']) expect(parseDay(v, '2026-12-09')).toBe('2026-12-09');
  });
});

describe('phaseOf', () => {
  const m = meeting();
  it('is next before the start, now from the start, done from the end', () => {
    expect(phaseOf(m, at('2026-12-09T04:59:00Z'))).toBe('next');
    expect(phaseOf(m, at('2026-12-09T05:00:00Z'))).toBe('now');
    expect(phaseOf(m, at('2026-12-09T05:29:00Z'))).toBe('now');
    expect(phaseOf(m, at('2026-12-09T05:30:00Z'))).toBe('done');
  });
});

describe('summarize and sortMembers', () => {
  const now = at('2026-12-09T05:10:00Z');
  const team = [
    member('Zara'),
    member('Anju', { connected: false }),
    member('Keerthi', { meetings: [forTeam(meeting({ id: 'k', start: '2026-12-09T08:00:00.000Z', end: '2026-12-09T09:00:00.000Z' }))] }),
    member('Veeresh', { meetings: [forTeam(meeting()), forTeam(meeting({ id: 'v2', start: '2026-12-09T10:00:00.000Z', end: '2026-12-09T10:30:00.000Z' }))] }),
  ];
  it('counts people, linked calendars, who is in a meeting now, and meetings', () => {
    expect(summarize(team, now)).toEqual({ people: 4, linked: 3, inMeetingNow: 1, meetings: 3 });
  });
  it('puts people in a meeting first, then those with meetings, then free, then not linked', () => {
    expect(sortMembers(team, now).map((m) => m.name)).toEqual(['Veeresh', 'Keerthi', 'Zara', 'Anju']);
  });
  it('does not count meetings of someone who is not linked', () => {
    expect(summarize([member('X', { connected: false, meetings: [forTeam(meeting())] })], now).meetings).toBe(0);
  });
});
