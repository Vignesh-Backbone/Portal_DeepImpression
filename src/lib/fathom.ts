/** Fathom's API (one key per person; a key reads what that person recorded or was given) and how its meetings map to Desk's. */
import type { MeetingInput } from '@/lib/meetingIngest';

const BASE = 'https://api.fathom.ai/external/v1';

export class FathomError extends Error {
  constructor(message: string, public code: 'bad_key' | 'busy' | 'fathom') { super(message); }
}

interface FPerson { name?: string | null; email?: string | null; is_external?: boolean }
export interface FathomMeeting {
  title?: string | null; meeting_title?: string | null; recording_id: number | string; url?: string | null; share_url?: string | null;
  created_at?: string; scheduled_start_time?: string | null; recording_start_time?: string | null; recording_end_time?: string | null;
  calendar_invitees?: FPerson[] | null; recorded_by?: FPerson | null;
  default_summary?: { markdown_formatted?: string | null } | null;
  action_items?: { description?: string | null; assignee?: FPerson | null }[] | null;
}

async function page(key: string, q: URLSearchParams): Promise<{ items: FathomMeeting[]; next_cursor: string | null }> {
  const res = await fetch(`${BASE}/meetings?${q}`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 401 || res.status === 403) throw new FathomError('Fathom does not accept this key. Make a new one in Fathom and paste it again.', 'bad_key');
  if (res.status === 429) throw new FathomError('Fathom is busy. Desk will try again at the next run.', 'busy');
  if (!res.ok) throw new FathomError(`Fathom said ${res.status}.`, 'fathom');
  const j = await res.json() as { items?: FathomMeeting[]; next_cursor?: string | null };
  return { items: j.items ?? [], next_cursor: j.next_cursor ?? null };
}

/** Throws a FathomError when the key does not work. */
export async function checkFathomKey(key: string): Promise<void> {
  await page(key, new URLSearchParams({ created_after: new Date(Date.now() - 86_400_000).toISOString() }));
}

/** Every meeting the key can read since then, with its summary and action points. */
export async function fathomMeetings(key: string, since: Date, maxPages = 10): Promise<FathomMeeting[]> {
  const out: FathomMeeting[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const q = new URLSearchParams({ created_after: since.toISOString(), include_summary: 'true', include_action_items: 'true' });
    if (cursor) q.set('cursor', cursor);
    const p = await page(key, q);
    out.push(...p.items);
    cursor = p.next_cursor;
    if (!cursor) break;
  }
  return out;
}

const TEAM_DOMAIN = '@backboneindia.com';

/** A Fathom meeting as Desk keeps it; null when it was not recorded by someone on the team (a work account). */
export function toMeetingInput(m: FathomMeeting, staff: { id: string; name: string; email: string }[]): MeetingInput | null {
  const by = (m.recorded_by?.email ?? '').toLowerCase().trim();
  const person = staff.find((s) => s.email.toLowerCase() === by);
  if (!person && !by.endsWith(TEAM_DOMAIN)) return null;
  const isTeam = (p: FPerson) => { const e = (p.email ?? '').toLowerCase().trim(); return e.endsWith(TEAM_DOMAIN) || staff.some((s) => s.email.toLowerCase() === e); };
  const guests = (m.calendar_invitees ?? []).filter((p) => (p.email || p.name) && p.is_external !== false && !isTeam(p));
  const start = m.recording_start_time ?? m.scheduled_start_time ?? m.created_at, end = m.recording_end_time;
  const minutes = start && end ? Math.round((+new Date(end) - +new Date(start)) / 60_000) : NaN;
  return {
    source: 'FATHOM', sourceId: String(m.recording_id), title: (m.meeting_title || m.title || 'Meeting').slice(0, 300), startAt: start ?? undefined,
    minutes: minutes >= 0 && minutes <= 1440 ? minutes : undefined,
    recordedBy: person?.name ?? m.recorded_by?.name ?? undefined, recordedById: person?.id,
    attendees: guests.map((g) => g.name || (g.email ?? '').split('@')[0]).join(', ').slice(0, 500) || undefined,
    guestEmails: guests.map((g) => g.email ?? '').filter(Boolean).slice(0, 100),
    summary: m.default_summary?.markdown_formatted?.slice(0, 20_000) ?? undefined, link: m.share_url ?? m.url ?? undefined, showClient: guests.length > 0,
    items: (m.action_items ?? []).filter((i) => i.description?.trim()).slice(0, 100).map((i) => ({ text: i.description!.trim().slice(0, 2000), owner: i.assignee?.name ?? undefined, ownerEmail: i.assignee?.email ?? undefined })),
  };
}
