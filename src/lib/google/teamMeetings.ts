/**
 * The team's meetings for one day, as admins see them on Team Time → Meetings.
 * Pure helpers only (no database, no Google calls), so they are easy to test.
 */
import type { Meeting } from '@/lib/google/calendar';

export interface TeamMeeting {
  id: string; title: string; start: string; end: string;
  meetLink: string | null; attendees: number; private: boolean;
}

export interface TeamMemberMeetings {
  userId: string; name: string; designation: string | null; avatarUrl: string | null;
  /** Has this person linked their Google Calendar? */
  connected: boolean;
  meetings: TeamMeeting[];
  /** Set when their calendar could not be read (for example access was withdrawn). */
  error?: string;
}

export interface TeamMeetingsDay { date: string; today: string; members: TeamMemberMeetings[] }

/** What an admin may see of someone else's meeting: a Private event is only "Busy", with no link. */
export function forTeam(m: Meeting): TeamMeeting {
  return m.private
    ? { id: m.id, title: 'Busy', start: m.start, end: m.end, meetLink: null, attendees: 0, private: true }
    : { id: m.id, title: m.title, start: m.start, end: m.end, meetLink: m.meetLink, attendees: m.attendees, private: false };
}

/** A yyyy-MM-dd from the query string, or today when it is missing or not a real date. */
export function parseDay(value: string | null | undefined, today: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value ? today : value;
}

export type MeetingPhase = 'done' | 'now' | 'next';

export function phaseOf(m: { start: string; end: string }, now: number): MeetingPhase {
  return now >= Date.parse(m.end) ? 'done' : now >= Date.parse(m.start) ? 'now' : 'next';
}

/** Headline numbers for the day. */
export function summarize(members: TeamMemberMeetings[], now: number) {
  const linked = members.filter((m) => m.connected);
  return {
    people: members.length,
    linked: linked.length,
    inMeetingNow: linked.filter((m) => m.meetings.some((x) => phaseOf(x, now) === 'now')).length,
    meetings: linked.reduce((n, m) => n + m.meetings.length, 0),
  };
}

/** People in a meeting right now come first, then people with meetings, then the rest; names A to Z inside each group. */
export function sortMembers(members: TeamMemberMeetings[], now: number): TeamMemberMeetings[] {
  const rank = (m: TeamMemberMeetings) => !m.connected ? 3 : m.meetings.some((x) => phaseOf(x, now) === 'now') ? 0 : m.meetings.length ? 1 : 2;
  return [...members].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
