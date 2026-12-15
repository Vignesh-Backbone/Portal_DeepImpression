import { describe, expect, it } from 'vitest';
import { toMeetingInput } from './fathom';
import { sameMeeting } from './meetings';
import { chatChoices } from './notifyPrefs';

const staff = [{ id: 'a', name: 'Asha', email: 'asha@backboneindia.com' }];
const base = { recording_id: 42, title: 'Brand call', recording_start_time: '2026-12-15T05:00:00Z', recording_end_time: '2026-12-15T05:45:00Z', recorded_by: { name: 'A', email: 'Asha@backboneindia.com' } };

describe('Fathom meetings', () => {
  it('maps a recording, keeping only outside people as guests', () => {
    const m = toMeetingInput({ ...base, calendar_invitees: [{ name: 'Ravi', email: 'ravi@brand.com', is_external: true }, { name: 'Asha', email: 'asha@backboneindia.com', is_external: false }], action_items: [{ description: ' Send the plan ', assignee: { name: 'Asha', email: 'asha@backboneindia.com' } }, { description: ' ' }] }, staff)!;
    expect(m).toMatchObject({ sourceId: '42', minutes: 45, recordedById: 'a', attendees: 'Ravi', guestEmails: ['ravi@brand.com'], showClient: true });
    expect(m.items).toEqual([{ text: 'Send the plan', owner: 'Asha', ownerEmail: 'asha@backboneindia.com' }]);
  });
  it('hides a team-only meeting from the client and leaves out personal accounts', () => {
    expect(toMeetingInput({ ...base, calendar_invitees: [] }, staff)!.showClient).toBe(false);
    expect(toMeetingInput({ ...base, recorded_by: { email: 'someone@gmail.com' } }, staff)).toBeNull();
  });
  it('knows one meeting recorded twice', () => {
    expect(sameMeeting({ title: 'Brand call', attendees: 'Ravi' }, { title: 'brand call', attendees: 'Ravi, Tom' })).toBe(true);
    expect(sameMeeting({ title: 'Weekly sync', attendees: 'Ravi' }, { title: 'Weekly sync', attendees: 'Tom' })).toBe(false);
    expect(sameMeeting({ title: 'Impromptu Google Meet Meeting', attendees: null }, { title: 'Impromptu Google Meet Meeting', attendees: null })).toBe(false);
  });
});

describe('chat alert choices', () => {
  it('are on until turned off', () => {
    expect(chatChoices(null)).toEqual({ popup: true, sound: true, device: true });
    expect(chatChoices({ chat: { sound: false } })).toEqual({ popup: true, sound: false, device: true });
  });
});
